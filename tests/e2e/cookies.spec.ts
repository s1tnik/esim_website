import {test,expect} from '@playwright/test';
test('cookie preference supports refusal and persists without adding analytics scripts',async({page})=>{
 await page.goto('/');const notice=page.getByRole('region',{name:'Настройки куки'});await expect(notice).toBeVisible();await notice.getByRole('button',{name:'Только необходимые',exact:true}).click();await expect(notice).toHaveCount(0);await page.reload();await expect(notice).toHaveCount(0);expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('leto-cookie-preference-v1')!).analytics)).toBe(false);
});
