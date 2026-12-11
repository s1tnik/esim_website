import type { PrismaClient, Prisma } from '@/generated/prisma/client';
import type { BuyerAccess } from '@/lib/checkout/access';
import { supportAccessWhere, supportStaffRole, scheduleSettings, hasSupportPending, SupportError } from './service';
import { staffText } from './privacy';
import { supportAvailability } from './schedule';
const threadSelect={id:true,category:true,status:true,revision:true,orderId:true,orderItemId:true,lastSeq:true,buyerReadSeq:true,agentReadSeq:true,helpful:true,actionPending:true,createdAt:true,updatedAt:true,waitingSince:true,closedAt:true,closedBy:true,retention:true,retentionReviewAt:true} satisfies Prisma.SupportThreadSelect;
const messageSelect={id:true,seq:true,sender:true,internal:true,needsReview:true,link:true,visibleAt:true,createdAt:true} satisfies Prisma.SupportMessageSelect;
export async function listBuyerSupport(db:PrismaClient,access:BuyerAccess,now=new Date()) {
  const rows=await db.supportThread.findMany({where:supportAccessWhere(access,now),select:{...threadSelect,_count:{select:{messages:{where:{internal:false,sender:{in:['AGENT','SYSTEM']},visibleAt:{lte:now}}}}}},orderBy:[{updatedAt:'desc'},{id:'desc'}],take:50});
  return Promise.all(rows.map(async row=>({id:row.id,category:row.category,status:row.status,orderId:row.orderId,orderItemId:row.orderItemId,updatedAt:row.updatedAt.toISOString(),unread:await db.supportMessage.count({where:{threadId:row.id,internal:false,sender:{in:['AGENT','SYSTEM']},visibleAt:{lte:now},seq:{gt:row.buyerReadSeq}}})})));
}
export async function buyerSupportDetail(db:PrismaClient,access:BuyerAccess,id:string,before?:number,now=new Date()) {
  const row=await db.supportThread.findFirst({where:{id,...supportAccessWhere(access,now)},select:threadSelect});if(!row)throw new SupportError('not_found');
  const descending=await db.supportMessage.findMany({where:{threadId:id,internal:false,visibleAt:{lte:now},...(before?{seq:{lt:before}}:{})},select:{...messageSelect,body:true},orderBy:{seq:'desc'},take:101});
  const more=descending.length>100, messages=descending.slice(0,100).reverse().map(({visibleAt,createdAt,...message})=>({...message,createdAt:createdAt.toISOString()}));
  const pending=await db.supportMessage.findFirst({where:{threadId:id,internal:false,visibleAt:{gt:now}},orderBy:{visibleAt:'asc'},select:{visibleAt:true}});
  return {id:row.id,category:row.category,status:row.status,helpful:row.helpful,closedAt:row.closedAt?.toISOString()??null,revision:row.revision,messages,hasEarlier:more,earlierThan:more?messages[0]?.seq:null,pendingFaqUntil:pending?.visibleAt.toISOString()??null,canClose:row.status!=='CLOSED'&&!await hasSupportPending(db,row),orderId:row.orderId};
}
export async function listStaffSupport(db:PrismaClient,actorId:string,options:{all?:boolean;orderId?:string}={},now=new Date()) {
  const role=await supportStaffRole(db,actorId),settings=await scheduleSettings(db);
  const rows=await db.supportThread.findMany({where:{purgeQueuedAt:null,...(options.all?{}:{status:{in:['QUEUED','IN_PROGRESS','WAITING_CUSTOMER']}}),...(options.orderId?{orderId:options.orderId}:{})},select:{...threadSelect,agentId:true,_count:{select:{messages:{where:{needsReview:true}}}}},orderBy:[{updatedAt:'asc'},{id:'asc'}],take:100});
  return {role,availability:supportAvailability(settings,now),settings:role==='ADMIN'?settings:null,notificationsConfigured:Boolean(process.env.SUPPORT_NOTIFY_EMAIL),threads:await Promise.all(rows.map(async row=>({id:row.id,category:row.category,status:row.status,revision:row.revision,orderId:row.orderId,updatedAt:row.updatedAt.toISOString(),assigned:Boolean(row.agentId),assignedToMe:row.agentId===actorId,reviewRequired:row._count.messages,waitingReview:row.status==='WAITING_CUSTOMER'&&!!row.waitingSince&&row.waitingSince.getTime()+settings.waitingDays*86400000<=now.getTime(),retention:row.retention,unread:await db.supportMessage.count({where:{threadId:row.id,sender:'BUYER',seq:{gt:row.agentReadSeq}}})})))};
}
export async function staffSupportDetail(db:PrismaClient,actorId:string,id:string,before?:number,now=new Date()) {
  const role=await supportStaffRole(db,actorId),owner=role==='ADMIN';
  const row=await db.supportThread.findUnique({where:{id,purgeQueuedAt:null},select:{...threadSelect,agentId:true,retentionReason:owner,order:{select:{id:true,status:true,totalMinor:true,currency:true,items:{select:{id:true,position:true,planName:true,refundedAt:true}}}}}});if(!row)throw new SupportError('not_found');
  // Two explicit SQL projections; SUPPORT never fetches raw body or buyer identity/contact fields.
  const where:Prisma.SupportMessageWhereInput={threadId:id,...(before?{seq:{lt:before}}:{})};
  const rows=owner?await db.supportMessage.findMany({where,select:{...messageSelect,body:true,safeBody:true},orderBy:{seq:'desc'},take:101}):await db.supportMessage.findMany({where,select:{...messageSelect,safeBody:true},orderBy:{seq:'desc'},take:101});
  const messages=rows.slice(0,100).reverse().map(message=>({id:message.id,seq:message.seq,sender:message.sender,internal:message.internal,needsReview:message.needsReview,link:message.link,createdAt:message.createdAt.toISOString(),body:owner&&'body'in message&&typeof message.body==='string'?message.body:message.safeBody??'Сообщение направлено владельцу на проверку. Исходный текст скрыт.',safeBody:owner?message.safeBody:undefined}));
  return {id:row.id,role,category:row.category,status:row.status,revision:row.revision,assigned:Boolean(row.agentId),assignedToMe:row.agentId===actorId,actionPending:row.actionPending,helpful:row.helpful,retention:row.retention,retentionReason:owner?row.retentionReason:undefined,retentionReviewAt:row.retentionReviewAt?.toISOString()??null,canClose:!await hasSupportPending(db,row),messages,hasEarlier:rows.length>100,earlierThan:rows.length>100?messages[0]?.seq:null,order:row.order?{...row.order,items:row.order.items.map(item=>({...item,planName:staffText(item.planName).safeBody??'Название скрыто',refundedAt:item.refundedAt?.toISOString()??null}))}:null};
}
export async function markSupportRead(db:PrismaClient,viewer:{buyer:BuyerAccess}|{actorId:string},id:string,through:number,now=new Date()) {
  if(!Number.isSafeInteger(through)||through<0)throw new SupportError('invalid');
  return db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM "SupportThread" WHERE id=${id}::uuid FOR UPDATE`;if('actorId'in viewer)await supportStaffRole(tx,viewer.actorId);const row=await tx.supportThread.findFirst({where:{id,purgeQueuedAt:null,...('buyer'in viewer?supportAccessWhere(viewer.buyer,now):{})},select:{id:true,updatedAt:true}});if(!row)throw new SupportError('not_found');const last=await tx.supportMessage.findFirst({where:{threadId:id,...('buyer'in viewer?{internal:false,visibleAt:{lte:now}}:{})},orderBy:{seq:'desc'},select:{seq:true}});const seq=Math.min(through,last?.seq??0),field='buyer'in viewer?'buyerReadSeq':'agentReadSeq';await tx.supportThread.updateMany({where:{id,[field]:{lt:seq}},data:{[field]:seq,updatedAt:row.updatedAt}});return {ok:true};});
}
export type BuyerSupportDetail=Awaited<ReturnType<typeof buyerSupportDetail>>;
export type StaffSupportDetail=Awaited<ReturnType<typeof staffSupportDetail>>;
export type StaffSupportQueue=Awaited<ReturnType<typeof listStaffSupport>>;
