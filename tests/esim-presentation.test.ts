import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activationDeadline,esimState,purchasedTariff,trafficSummary} from '../src/lib/fulfillment/presentation';
import {accountReturnTo} from '../src/lib/account/navigation';
test('purchased terms use their snapshot and do not expose additional stored fields',()=>{
 const tariff=purchasedTariff({unlimited:true,activationWindowDays:90,networkTypes:['5G'],costAmount:99,secret:'hidden',coverages:[{name:'Турция',code:'TR',operators:['Operator']}]},{planName:'Купленный тариф',durationDays:7,dataAllowanceMb:'1024',isDaily:false});
 assert.equal(tariff.days,7);assert.equal(tariff.activationWindowDays,90);assert.equal(tariff.country,'Турция');assert.equal('costAmount' in tariff,false);assert.equal('secret' in tariff,false);
 const deadline=activationDeadline('2026-01-01T14:00:00Z',90);assert.equal(deadline,'2026-04-01T14:00:00.000Z');
 assert.equal(esimState({deadline,activatedAt:null,expiresAt:null,remainingMb:null},new Date('2026-01-03')).code,'READY');
 assert.equal(esimState({deadline,activatedAt:null,expiresAt:null,remainingMb:null},new Date('2026-04-02')).code,'ACTIVATION_EXPIRED');
});
test('unknown traffic and exhausted daily quota cannot end an unlimited package',()=>{
 const traffic=trafficSummary({allowanceMb:'1024',usageMb:'1024',daily:true,unlimited:true});assert.equal(traffic.remainingMb,null);
 const input={deadline:null,activatedAt:'2026-01-01T00:00:00Z',expiresAt:'2026-01-08T00:00:00Z',remainingMb:traffic.remainingMb};
 assert.equal(esimState(input,new Date('2026-01-03')).code,'ACTIVE');assert.equal(esimState({...input,remainingMb:'0'},new Date('2026-01-03')).code,'EXHAUSTED');assert.equal(esimState(input,new Date('2026-01-09')).code,'EXPIRED');
 assert.equal(esimState({...input,refunded:true},new Date('2026-01-03')).code,'REFUNDED');
});
test('post-login destination accepts only known personal account screens',()=>{
 assert.equal(accountReturnTo('/account?tab=loyalty'),'/account?tab=loyalty');for(const unsafe of ['https://foreign.example','//foreign.example','/admin','/account?tab=unknown'])assert.equal(accountReturnTo(unsafe),'/account');
});
