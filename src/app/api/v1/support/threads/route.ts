import {prepareSupportPrivacy} from '@/lib/support/cleanup';
import {checkOrigin,jsonPrivate,readAuthJson} from '@/lib/auth/http';
import {buyerAccess} from '@/lib/checkout/http';
import {getDb} from '@/lib/db/client';
import {listBuyerSupport} from '@/lib/support/read';
import {startSupportThread} from '@/lib/support/service';
import {supportFailure,supportUnavailable} from '@/lib/support/http';
export async function GET(){try{const disabled=supportUnavailable();if(disabled)return disabled;await prepareSupportPrivacy(getDb());const {access}=await buyerAccess();return jsonPrivate({threads:await listBuyerSupport(getDb(),access)});}catch(error){return supportFailure(error);}}
export async function POST(request:Request){try{if(!checkOrigin(request))return jsonPrivate({message:'Запрос отклонён.'},403);const disabled=supportUnavailable();if(disabled)return disabled;await prepareSupportPrivacy(getDb());const {access}=await buyerAccess();return jsonPrivate(await startSupportThread(getDb(),access,await readAuthJson(request,16384)),201);}catch(error){return supportFailure(error);}}
