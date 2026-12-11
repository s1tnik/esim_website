import {prepareSupportPrivacy} from '@/lib/support/cleanup';
import {z} from 'zod';
import {currentUser,jsonPrivate} from '@/lib/auth/http';
import {getDb} from '@/lib/db/client';
import {listStaffSupport} from '@/lib/support/read';
import {supportFailure} from '@/lib/support/http';
const filters=z.object({all:z.enum(['true','false']).optional(),orderId:z.uuid().optional()}).strict();
export async function GET(request:Request){const user=await currentUser();if(!user||!['ADMIN','SUPPORT'].includes(user.role))return jsonPrivate({message:'Не найдено.'},404);const parsed=filters.safeParse(Object.fromEntries(new URL(request.url).searchParams));if(!parsed.success)return jsonPrivate({message:'Проверьте фильтр заказа.'},400);try{await prepareSupportPrivacy(getDb());return jsonPrivate(await listStaffSupport(getDb(),user.id,{all:parsed.data.all==='true',orderId:parsed.data.orderId}));}catch(error){return supportFailure(error);}}
