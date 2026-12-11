import {prepareSupportPrivacy} from '@/lib/support/cleanup';
import {z} from 'zod';
import {checkOrigin,jsonPrivate,readAuthJson} from '@/lib/auth/http';
import {buyerAccess} from '@/lib/checkout/http';
import {getDb} from '@/lib/db/client';
import {buyerSupportDetail,markSupportRead} from '@/lib/support/read';
import {buyerSupportAction,SupportError} from '@/lib/support/service';
import {supportFailure,supportUnavailable} from '@/lib/support/http';
const read=z.object({action:z.literal('read'),through:z.number().int().nonnegative()}).strict();
const paging=z.object({before:z.coerce.number().int().positive().optional()}).strict();
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){try{const disabled=supportUnavailable();if(disabled)return disabled;await prepareSupportPrivacy(getDb());const {id}=await params;if(!z.uuid().safeParse(id).success)throw new SupportError('not_found');const query=paging.safeParse(Object.fromEntries(new URL(request.url).searchParams));if(!query.success)throw new SupportError('invalid');const {access}=await buyerAccess();return jsonPrivate(await buyerSupportDetail(getDb(),access,id,query.data.before));}catch(error){return supportFailure(error);}}
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){try{if(!checkOrigin(request))return jsonPrivate({message:'Запрос отклонён.'},403);const disabled=supportUnavailable();if(disabled)return disabled;await prepareSupportPrivacy(getDb());const {id}=await params;if(!z.uuid().safeParse(id).success)throw new SupportError('not_found');const {access}=await buyerAccess(),input=await readAuthJson(request,16384),seen=read.safeParse(input);return jsonPrivate(seen.success?await markSupportRead(getDb(),{buyer:access},id,seen.data.through):await buyerSupportAction(getDb(),access,id,input));}catch(error){return supportFailure(error);}}
