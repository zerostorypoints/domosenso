import {expect,test} from '@playwright/test';
import {components as publications} from '../content/publication.json';
import {components as componentRecords} from '../src/generated/content.json';

const repository='https://github.com/zerostorypoints/domosenso';
const publishedCommits=new Map(publications.map(({id,commit})=>[id,commit]));

test('the release ledger lists the versions selected for publication',async({page})=>{
 await page.goto('/releases/');
 const ledger=page.locator('.doc-list');
 await expect(ledger.getByRole('link')).toHaveCount(publications.length);
 for(const {id,version} of publications){
  const release=ledger.locator(`a[href="/components/${id}/"]`);
  await expect(release.locator('.mono')).toHaveText(version);
 }
});

test('component pages link to the published component and renderer revisions',async({page})=>{
 for(const {id,version,commit} of publications){
  await test.step(id,async()=>{
   await page.goto(`/components/${id}/`);
   const release=page.locator('.release-panel');
   await expect(release.getByText(version,{exact:true})).toBeVisible();
   await expect(release.getByRole('link',{name:'View release source',exact:true})).toHaveAttribute(
    'href',`${repository}/tree/${commit}/components/${id}`,
   );

   const record=componentRecords.find(component=>component.id===id);
   if(!record) throw new Error(`Missing website content for ${id}`);
   const views=page.locator('#views').getByRole('article');
   await expect(views).toHaveCount(record.views.length);
   for(const [index,{owner,title,evidencePath}] of record.views.entries()){
    const revision=publishedCommits.get(owner);
    if(!revision) throw new Error(`Missing publication metadata for renderer ${owner}`);
    const view=views.nth(index);
    await expect(view.getByRole('heading',{name:title,exact:true})).toBeVisible();
    await view.getByText('Layout and source',{exact:true}).click();
    await expect(view.getByRole('link',{name:/View rendering source/})).toHaveAttribute(
     'href',`${repository}/blob/${revision}/${evidencePath}`,
    );
   }
  });
 }
});
