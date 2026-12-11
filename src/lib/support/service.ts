import { createHash } from 'node:crypto';
import type { PrismaClient, Prisma, SupportThread } from '@/generated/prisma/client';
import { orderAccessWhere, type BuyerAccess } from '@/lib/checkout/access';
import { publishedContent } from '@/lib/content/service';
import { defaultFaqCategory } from './constants';
import { createSupportInput, buyerSupportInput, staffSupportInput, supportSettingsInput } from './input';
import { staffText } from './privacy';
import { supportAvailability, type SupportSchedule } from './schedule';
type Tx = Prisma.TransactionClient;
export class SupportError extends Error { constructor(readonly kind: 'forbidden'|'not_found'|'invalid'|'conflict'|'rate_limit'|'pending'|'unavailable') { super(kind); } }
export const supportEnabled = () => process.env.SUPPORT_CHAT_MODE === 'manual';
export const supportAccessWhere = (access: BuyerAccess, now = new Date()): Prisma.SupportThreadWhereInput => ({ purgeQueuedAt:null, OR: [ ...(access.userId ? [{ userId: access.userId }] : []), ...(access.guestSessionId ? [{ userId: null, guestSessionId: access.guestSessionId, guestSession: { expiresAt: { gt: now } } }] : []) ] });
async function validAccess(tx: Tx, access: BuyerAccess, now: Date) {
  if (access.userId && await tx.user.count({where:{id:access.userId}})) return;
  if (!access.userId && access.guestSessionId && await tx.guestSession.count({where:{id:access.guestSessionId,expiresAt:{gt:now}}})) return;
  throw new SupportError('forbidden');
}
export async function supportStaffRole(tx: Pick<Tx,'user'>, actorId: string) { const user=await tx.user.findUnique({where:{id:actorId},select:{role:true}});if(!user || !['ADMIN','SUPPORT'].includes(user.role))throw new SupportError('forbidden');return user.role; }
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function requestLock(tx:Tx, key:string) { await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`support-request:${key}`},0))`; }
async function replay(tx:Tx,key:string,hash:string) { const event=await tx.supportAction.findUnique({where:{requestKey:key}});if(event && event.fingerprint!==hash)throw new SupportError('conflict');return event ? {id:event.threadId} : null; }
async function rate(tx:Tx,principal:string,now:Date) {
  const key=`support:${principal}`;await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`;
  const windowStart=new Date(Math.floor(now.getTime()/60000)*60000), row=await tx.authRateLimit.findUnique({where:{key}}), same=row?.windowStart.getTime()===windowStart.getTime();
  if(same && row.count>=30)throw new SupportError('rate_limit');
  await tx.authRateLimit.upsert({where:{key},create:{key,windowStart,count:1,expiresAt:new Date(windowStart.getTime()+60000)},update:{windowStart,count:same?{increment:1}:1,expiresAt:new Date(windowStart.getTime()+60000)}});
}
export async function scheduleSettings(db:Pick<Tx,'supportSettings'>) { const row=await db.supportSettings.findUnique({where:{id:'main'}}); const parsed=supportSettingsInput.safeParse({expectedRevision:row?.revision??0,weekdays:row?.weekdays??[],exceptions:row?.exceptions??[],waitingDays:row?.waitingDays??7});if(!parsed.success)throw new SupportError('unavailable');return parsed.data; }
export async function updateSupportSettings(db:PrismaClient,actorId:string,raw:unknown) {
  const parsed=supportSettingsInput.safeParse(raw);if(!parsed.success)throw new SupportError('invalid');const data=parsed.data;
  return db.$transaction(async tx=>{if(await supportStaffRole(tx,actorId)!=='ADMIN')throw new SupportError('forbidden');await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('support-settings',0))`;const current=await tx.supportSettings.findUnique({where:{id:'main'}});if((current?.revision??0)!==data.expectedRevision)throw new SupportError('conflict');await tx.supportSettings.upsert({where:{id:'main'},create:{id:'main',weekdays:data.weekdays,exceptions:data.exceptions,waitingDays:data.waitingDays},update:{revision:{increment:1},weekdays:data.weekdays,exceptions:data.exceptions,waitingDays:data.waitingDays}});await tx.auditLog.create({data:{actorId,action:'support.schedule',entityType:'SupportSettings',entityId:'main'}});return {ok:true};});
}
async function event(tx:Tx,thread:SupportThread,actorId:string|null,action:string,key:string,hash:string) { await tx.supportAction.create({data:{threadId:thread.id,revision:thread.revision,actorId,action,requestKey:key,fingerprint:hash}});await tx.auditLog.create({data:{actorId,action:`support.${action}`,entityType:'SupportThread',entityId:thread.id}}); }
async function message(tx:Tx,thread:SupportThread,sender:string,body:string,now:Date,options?:{internal?:boolean;visibleAt?:Date;link?:string}) { thread.lastSeq++;await tx.supportMessage.create({data:{threadId:thread.id,seq:thread.lastSeq,sender,body,...staffText(body),internal:options?.internal??false,visibleAt:options?.visibleAt??now,link:options?.link}}); }
async function queue(tx:Tx,thread:SupportThread,now:Date) { const announce=thread.status==='SELF_SERVICE';thread.status=thread.agentId?'IN_PROGRESS':'QUEUED';thread.waitingSince=null;if(!thread.agentId&&announce)await message(tx,thread,'SYSTEM',supportAvailability(await scheduleSettings(tx),now).message,now); }
async function notify(tx:Tx,thread:SupportThread) { if(await tx.outbox.count({where:{topic:'support.notify',aggregateId:thread.id,status:{in:['PENDING','RUNNING']}}}))return;await tx.outbox.create({data:{topic:'support.notify',aggregateId:thread.id,dedupKey:`support-notify:${thread.id}:${thread.revision}`}}); }
async function lockThread(tx:Tx,id:string) { const ref=await tx.supportThread.findUnique({where:{id},select:{orderId:true}});if(!ref)throw new SupportError('not_found');if(ref.orderId)await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${ref.orderId}::uuid FOR UPDATE`;await tx.$queryRaw`SELECT id FROM "SupportThread" WHERE id=${id}::uuid FOR UPDATE`;const thread=await tx.supportThread.findUnique({where:{id}});if(!thread||thread.purgeQueuedAt)throw new SupportError('not_found');return thread; }
async function buyerThread(tx:Tx,access:BuyerAccess,id:string,now:Date) { if(!await tx.supportThread.count({where:{id,...supportAccessWhere(access,now)}}))throw new SupportError('not_found');return lockThread(tx,id); }
async function persist(tx:Tx,thread:SupportThread) { await tx.supportThread.update({where:{id:thread.id},data:{revision:thread.revision,lastSeq:thread.lastSeq,status:thread.status,agentId:thread.agentId,waitingSince:thread.waitingSince,helpful:thread.helpful,actionPending:thread.actionPending,closedAt:thread.closedAt,closedBy:thread.closedBy,retention:thread.retention,retentionReason:thread.retentionReason,retentionReviewAt:thread.retentionReviewAt}}); }
export async function claimSupportGuest(db:PrismaClient,access:BuyerAccess,now=new Date()) { if(!access.userId || !access.guestSessionId)return;await db.$transaction(async tx=>{await validAccess(tx,{guestSessionId:access.guestSessionId},now);await validAccess(tx,{userId:access.userId},now);await tx.supportThread.updateMany({where:{guestSessionId:access.guestSessionId,userId:null},data:{userId:access.userId,guestSessionId:null}});}); }
export async function startSupportThread(db:PrismaClient,access:BuyerAccess,raw:unknown,now=new Date()) {
  const parsed=createSupportInput.safeParse(raw);if(!parsed.success)throw new SupportError('invalid');const data=parsed.data, hash=fingerprint([access,data]);
  return db.$transaction(async tx=>{
    await validAccess(tx,access,now);await requestLock(tx,data.requestKey);const previous=await replay(tx,data.requestKey,hash);if(previous)return previous;
    if(await tx.supportPurge.count({where:{requestKeys:{has:data.requestKey}}}))throw new SupportError('conflict');await rate(tx,access.userId??access.guestSessionId!,now);
    if(data.orderId){await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${data.orderId}::uuid FOR UPDATE`;const order=await tx.order.findFirst({where:{id:data.orderId,...orderAccessWhere(access)},select:{id:true,items:{select:{id:true}}}});if(!order || data.orderItemId&&!order.items.some(i=>i.id===data.orderItemId))throw new SupportError('not_found');}
    let answer:{question:string;answer:string;id:string}|undefined;
    if(data.faqId){const faq=await publishedContent(tx,'faq');if(faq.kind!=='faq')throw new SupportError('unavailable');answer=faq.items.find(i=>i.id===data.faqId && (i.category??defaultFaqCategory(i.id))===data.category);if(!answer)throw new SupportError('invalid');}
    const thread=await tx.supportThread.create({data:{userId:access.userId??null,guestSessionId:access.userId?null:access.guestSessionId,orderId:data.orderId,orderItemId:data.orderItemId,category:data.category,retention:data.category==='REFUND'?'REVIEW':'NORMAL'}});
    if(answer){await message(tx,thread,'BUYER',answer.question,now);await message(tx,thread,'FAQ',answer.answer.length>600?answer.answer.slice(0,600)+'…':answer.answer,now,{visibleAt:new Date(now.getTime()+3000),link:answer.id==='installation'?'/help/installation':`/help/faq#${answer.id}`});}
    else {await message(tx,thread,'BUYER',data.text!,now);await queue(tx,thread,now);await notify(tx,thread);}
    await persist(tx,thread);await event(tx,thread,null,'created',data.requestKey,hash);return {id:thread.id};
  });
}
export async function hasSupportPending(tx:Pick<Tx,'orderItem'|'refund'|'refundClaim'>,thread:Pick<SupportThread,'actionPending'|'orderId'|'orderItemId'>) {
  if(thread.actionPending)return true;if(!thread.orderId)return false;
  const itemWhere={orderId:thread.orderId,...(thread.orderItemId?{id:thread.orderItemId}:{})};
  return Boolean(await tx.refundClaim.count({where:{orderId:thread.orderId,...(thread.orderItemId?{orderItemId:thread.orderItemId}:{}),status:{in:['OPEN','IN_REVIEW','APPROVED']}}}) || await tx.refund.count({where:{orderId:thread.orderId,status:{in:['PENDING','PROCESSING','UNKNOWN','NEEDS_REVIEW']}}}) || await tx.orderItem.count({where:{...itemWhere,refundedAt:null,esim:null,order:{paidAt:{not:null},status:{notIn:['CANCELED','REFUNDED']}}}}));
}
export async function buyerSupportAction(db:PrismaClient,access:BuyerAccess,id:string,raw:unknown,now=new Date()) {
  const parsed=buyerSupportInput.safeParse(raw);if(!parsed.success)throw new SupportError('invalid');const data=parsed.data,hash=fingerprint([access,id,data]);
  return db.$transaction(async tx=>{await validAccess(tx,access,now);await requestLock(tx,data.requestKey);const thread=await buyerThread(tx,access,id,now),previous=await replay(tx,data.requestKey,hash);if(previous)return previous;if(thread.status==='CLOSED')throw new SupportError('conflict');await rate(tx,access.userId??access.guestSessionId!,now);thread.revision++;
    if(data.action==='faq'){const faq=await publishedContent(tx,'faq');const answer=faq.kind==='faq'?faq.items.find(i=>i.id===data.faqId):null;if(!answer)throw new SupportError('invalid');await message(tx,thread,'BUYER',answer.question,now);await message(tx,thread,'FAQ',answer.answer.length>600?answer.answer.slice(0,600)+'…':answer.answer,now,{visibleAt:new Date(now.getTime()+3000),link:answer.id==='installation'?'/help/installation':`/help/faq#${answer.id}`});}
    else if(data.action==='message'){await message(tx,thread,'BUYER',data.text,now);await queue(tx,thread,now);await notify(tx,thread);}
    else if(data.action==='transfer'){if(thread.status==='SELF_SERVICE'){await queue(tx,thread,now);await notify(tx,thread);}}
    else if(data.action==='helpful')thread.helpful=true;
    else {if(!await tx.supportMessage.count({where:{threadId:id,sender:{in:['FAQ','AGENT']},internal:false,visibleAt:{lte:now}}}))throw new SupportError('conflict');if(await hasSupportPending(tx,thread))throw new SupportError('pending');thread.status='CLOSED';thread.closedAt=now;thread.closedBy='BUYER';await message(tx,thread,'SYSTEM','Обращение закрыто покупателем. Переписка будет очищена по правилам хранения LETO.',now);}
    await persist(tx,thread);await event(tx,thread,null,data.action,data.requestKey,hash);return {id};
  });
}
export async function staffSupportAction(db:PrismaClient,actorId:string,id:string,raw:unknown,now=new Date()) {
  const parsed=staffSupportInput.safeParse(raw);if(!parsed.success)throw new SupportError('invalid');const data=parsed.data,hash=fingerprint([actorId,id,data]);
  return db.$transaction(async tx=>{const role=await supportStaffRole(tx,actorId);await requestLock(tx,data.requestKey);const thread=await lockThread(tx,id),previous=await replay(tx,data.requestKey,hash);if(previous)return previous;if(thread.revision!==data.expectedRevision)throw new SupportError('conflict');if(['retain','release','review'].includes(data.action) && role!=='ADMIN')throw new SupportError('forbidden');if(thread.status==='CLOSED'&&!['retain','release','review'].includes(data.action))throw new SupportError('conflict');await rate(tx,actorId,now);thread.revision++;
    if(data.action==='take'){if(thread.agentId && thread.agentId!==actorId && role!=='ADMIN')throw new SupportError('conflict');thread.agentId=actorId;thread.status='IN_PROGRESS';thread.waitingSince=null;await message(tx,thread,'SYSTEM','Сотрудник подключился к диалогу.',now);}
    else if(data.action==='retain'){if(!data.text||!data.reviewAt||new Date(data.reviewAt)<=now)throw new SupportError('invalid');thread.retention='HELD';thread.retentionReason=data.text;thread.retentionReviewAt=new Date(data.reviewAt);}
    else if(data.action==='release'){if(!data.text)throw new SupportError('invalid');thread.retention='NORMAL';thread.retentionReason=null;thread.retentionReviewAt=null;}
    else if(data.action==='review'){if(!data.messageId||!data.text)throw new SupportError('invalid');const safe=staffText(data.text);if(safe.needsReview)throw new SupportError('invalid');const changed=await tx.supportMessage.updateMany({where:{id:data.messageId,threadId:id},data:safe});if(!changed.count)throw new SupportError('not_found');}
    else {if(data.action!=='note' && thread.agentId!==actorId)throw new SupportError('conflict');
      if(data.action==='reply'||data.action==='note'){if(!data.text)throw new SupportError('invalid');await message(tx,thread,'AGENT',data.text,now,{internal:data.action==='note'});if(data.action==='reply'){thread.status='WAITING_CUSTOMER';thread.waitingSince=now;}}
      else if(data.action==='wait'){thread.status='WAITING_CUSTOMER';thread.waitingSince=now;await message(tx,thread,'SYSTEM','Для продолжения нужны уточнения от покупателя. Можно ответить в этом чате.',now);}
      else if(data.action==='pending'||data.action==='clearPending')thread.actionPending=data.action==='pending';
      else {if(await hasSupportPending(tx,thread))throw new SupportError('pending');thread.status='CLOSED';thread.closedAt=now;thread.closedBy='STAFF';await message(tx,thread,'SYSTEM','Обращение закрыто сотрудником. Переписка будет очищена по правилам хранения LETO.',now);}
    }
    await persist(tx,thread);await event(tx,thread,actorId,data.action,data.requestKey,hash);return {id};
  });
}
