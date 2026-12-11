import {prepareSupportPrivacy} from '@/lib/support/cleanup';
import {checkOrigin,cookieOptions,jsonPrivate} from '@/lib/auth/http';
import {buyerAccess,GUEST_COOKIE} from '@/lib/checkout/http';
import {createGuestSession} from '@/lib/checkout/access';
import {getDb} from '@/lib/db/client';
import {claimSupportGuest} from '@/lib/support/service';
import {supportFailure,supportUnavailable} from '@/lib/support/http';
export async function POST(request:Request){try{if(!checkOrigin(request))return jsonPrivate({message:'Запрос отклонён.'},403);const disabled=supportUnavailable();if(disabled)return disabled;await prepareSupportPrivacy(getDb());const {access,user}=await buyerAccess(),response=jsonPrivate({ok:true});if(!user&&!access.guestSessionId){const guest=await createGuestSession(getDb());response.cookies.set(GUEST_COOKIE,guest.token,cookieOptions(guest.expiresAt));}else if(user&&access.guestSessionId)await claimSupportGuest(getDb(),access);return response;}catch(error){return supportFailure(error);}}
