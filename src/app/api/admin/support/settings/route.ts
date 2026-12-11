import {currentUser,checkOrigin,jsonPrivate,readAuthJson} from '@/lib/auth/http';
import {getDb} from '@/lib/db/client';
import {updateSupportSettings} from '@/lib/support/service';
import {supportFailure} from '@/lib/support/http';
export async function POST(request:Request){if(!checkOrigin(request))return jsonPrivate({message:'Запрос отклонён.'},403);const user=await currentUser();if(user?.role!=='ADMIN')return jsonPrivate({message:'Не найдено.'},404);try{return jsonPrivate(await updateSupportSettings(getDb(),user.id,await readAuthJson(request,16384)));}catch(error){return supportFailure(error);}}
