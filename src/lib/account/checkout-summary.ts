import {getDb} from '@/lib/db/client';
import {readLoyaltyStateTx} from '@/lib/loyalty/ledger';
import {loyaltyTier} from '@/lib/pricing/quote';
export async function checkoutAccount(userId:string){const state=await getDb().$transaction(tx=>readLoyaltyStateTx(tx,userId),{isolationLevel:'RepeatableRead'}),tier=loyaltyTier(state.lifetimeNetCashMinor);return{availablePoints:Math.max(0,state.availablePoints-state.debtPoints),cashbackPercent:tier.cashbackPercent,spendingPercent:tier.spendingPercent};}
