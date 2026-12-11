import {test} from 'node:test';
import assert from 'node:assert/strict';
import {staffText} from '../src/lib/support/privacy';
import {supportAvailability} from '../src/lib/support/schedule';
import {createSupportInput,supportSettingsInput} from '../src/lib/support/input';
import {randomUUID} from 'node:crypto';
test('staff copies redact recognized contacts, account names, links, numbers and zero-width email characters',()=>{
 const raw='Почта ivan\u200b@example.ru, +7 (999) 123-45-67, @ivan_name, https://t.me/x. Код 123456';const result=staffText(raw);const text=JSON.stringify(result);for(const secret of ['ivan@example','999','ivan_name','t.me','123456'])assert.ok(!text.includes(secret));assert.equal(result.needsReview,false);
});
test('installation secrets, encoded long tokens and uncertain obfuscated contacts are withheld for owner review',()=>{
 for(const body of ['LPA:1$private.example$secret','ICCID 1234567890123456789','Код активации: SECRET','vasya собака mail точка ru','eyJjb250YWN0IjoiYUBiLmNvbSJ9'])assert.deepEqual(staffText(body),{safeBody:null,needsReview:true});
 assert.equal(staffText('Роуминг включён, сети нет').safeBody,'Роуминг включён, сети нет');
});
test('Moscow support schedule switches exactly at 19:00 and respects holidays and special working days',()=>{
 const schedule={weekdays:[1,2,3,4,5],exceptions:[{date:'2026-12-11',working:false},{date:'2026-12-12',working:true}]};
 assert.equal(supportAvailability(schedule,new Date('2026-12-10T15:59:59Z')).open,true);
 assert.equal(supportAvailability(schedule,new Date('2026-12-10T16:00:00Z')).nextOpening,'2026-12-12');
 assert.equal(supportAvailability(schedule,new Date('2026-12-12T06:00:00Z')).open,true);
 assert.equal(supportAvailability(schedule,new Date('2026-12-12T16:00:00Z')).nextOpening,'2026-12-14');
 assert.equal(supportAvailability({weekdays:[],exceptions:[]}).nextOpening,null);
});
test('support commands reject attachments, unscoped positions and invented content fields',()=>{
 const requestKey=randomUUID();assert.equal(createSupportInput.safeParse({category:'ABOUT',text:'Вопрос',requestKey,attachments:[]}).success,false);
 assert.equal(createSupportInput.safeParse({category:'ABOUT',text:'Вопрос',requestKey,orderItemId:randomUUID()}).success,false);
 assert.equal(createSupportInput.safeParse({category:'ABOUT',text:'Вопрос',faqId:'compatibility',requestKey}).success,false);
 assert.equal(supportSettingsInput.safeParse({expectedRevision:0,weekdays:[1,1],exceptions:[],waitingDays:7}).success,false);
});
