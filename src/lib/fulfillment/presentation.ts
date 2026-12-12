import {z} from 'zod';
import {trafficSummary} from './traffic';
import type {Plan} from '@/lib/catalog';
const snapshotSchema=z.object({name:z.string().optional(),description:z.string().nullable().optional(),unlimited:z.boolean().optional(),networkTypes:z.array(z.string()).optional(),hotspotAllowed:z.boolean().nullable().optional(),activationWindowDays:z.number().int().positive().nullable().optional(),highSpeedDailyGb:z.number().nonnegative().nullable().optional(),throttledSpeed:z.object({value:z.number().nonnegative(),unit:z.string()}).nullable().optional(),coverages:z.array(z.object({code:z.string(),name:z.string(),operators:z.array(z.string()).optional()})).optional()});
export function purchasedTariff(snapshot:unknown,item:{planName:string;durationDays:number;dataAllowanceMb:string|null;isDaily:boolean}):Plan {
 const data=snapshotSchema.safeParse(snapshot),value=data.success?data.data:{};
 return {id:'purchased',name:item.planName,country:value.coverages?.map(country=>country.name).join(', ')||'Покрытие не указано',code:'',region:'',flag:'',days:item.durationDays,gb:item.dataAllowanceMb===null?null:Number(item.dataAllowanceMb)/1024,price:0,isDaily:item.isDaily,...value,coverages:value.coverages?.map(country=>({...country,region:''})),operators:[...new Set(value.coverages?.flatMap(country=>country.operators??[])??[])]};
}
export function activationDeadline(paidAt:string|null,days:number|null|undefined) {
 if(!paidAt||!days)return null;const date=new Date(paidAt);if(!Number.isFinite(date.getTime()))return null;return new Date(date.getTime()+days*86400000).toISOString();
}
export function esimState(input:{activatedAt:string|null;expiresAt:string|null;deadline:string|null;remainingMb:string|null;refunded?:boolean;refundPending?:boolean},now=new Date()) {
 if(input.refunded)return {code:'REFUNDED',label:'Возвращена',completed:true};
 if(input.refundPending)return {code:'REFUND_PENDING',label:'Возврат обрабатывается',completed:false};
 if(input.expiresAt&&new Date(input.expiresAt)<=now)return {code:'EXPIRED',label:'Срок закончился',completed:true};
 if(!input.activatedAt&&input.deadline&&new Date(input.deadline)<=now)return {code:'ACTIVATION_EXPIRED',label:'Срок начала использования истёк',completed:true};
 if(input.activatedAt&&input.remainingMb==='0')return {code:'EXHAUSTED',label:'Трафик закончился',completed:true};
 return input.activatedAt?{code:'ACTIVE',label:'Пакет действует',completed:false}:{code:'READY',label:'Готова к установке',completed:false};
}
export function trafficLabel(mb:string|null) {if(mb===null)return 'Данные пока недоступны';const amount=Number(mb);return amount<1024?`${amount.toLocaleString('ru-RU',{maximumFractionDigits:2})} МБ`:`${(amount/1024).toLocaleString('ru-RU',{maximumFractionDigits:2})} ГБ`;}
export {trafficSummary};
