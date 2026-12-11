import {prepareSupportPrivacy} from '@/lib/support/cleanup';
import {z} from 'zod';
import {currentUser,checkOrigin,jsonPrivate,readAuthJson} from '@/lib/auth/http';
import {getDb} from '@/lib/db/client';
import {staffSupportDetail,markSupportRead} from '@/lib/support/read';
import {staffSupportAction,SupportError} from '@/lib/support/service';
import {supportFailure} from '@/lib/support/http';
const read=z.object({action:z.literal('read'),through:z.number().int().nonnegative()}).strict();
const paging=z.object({before:z.coerce.number().int().positive().optional()}).strict();
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){const user=await currentUser();if(!user||!['ADMIN','SUPPORT'].includes(user.role))return jsonPrivate({message:'Не найдено.'},404);try{await prepareSupportPrivacy(getDb());const {id}=await params;if(!z.uuid().safeParse(id).success)throw new SupportError('not_found');const query=paging.safeParse(Object.fromEntries(new URL(request.url).searchParams));if(!query.success)throw new SupportError('invalid');return jsonPrivate(await staffSupportDetail(getDb(),user.id,id,query.data.before));}catch(error){return supportFailure(error);}}
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){if(!checkOrigin(request))return jsonPrivate({message:'Запрос отклонён.'},403);const user=await currentUser();if(!user||!['ADMIN','SUPPORT'].includes(user.role))return jsonPrivate({message:'Не найдено.'},404);try{await prepareSupportPrivacy(getDb());const {id}=await params;if(!z.uuid().safeParse(id).success)throw new SupportError('not_found');const input=await readAuthJson(request,16384),seen=read.safeParse(input);return jsonPrivate(seen.success?await markSupportRead(getDb(),{actorId:user.id},id,seen.data.through):await staffSupportAction(getDb(),user.id,id,input));}catch(error){return supportFailure(error);}}
