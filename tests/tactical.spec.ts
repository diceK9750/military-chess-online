import { expect, test, type Page } from '@playwright/test';
import { Vector3 } from 'three';
import { defaultPlacement } from '../src/dev/fixtures';
import { startGame } from '../src/game/game';
import { sitePoint } from '../src/battlefield3d/state';
import type { Site } from '../src/game/types';
import { createSavedMatch, MATCH_STORAGE_KEY } from '../src/save/match';
import { notebookKey } from '../src/tactical/notebook';
import { displayedCamera } from './battlefieldCamera';

test.use({ launchOptions:{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']} });
const entry=process.env.BATTLEFIELD_TEST_URL??'/';
const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true});
const resume=async(page:Page)=>{
  await button(page,'続きから').click();
  await expect(page.locator('canvas[data-camera-pose]')).toBeVisible();
};
async function open(page:Page) {
  const match=createSavedMatch(startGame(defaultPlacement(1),defaultPlacement(2),1),'easy',13);
  await page.goto(entry);
  await page.evaluate(([key,data])=>localStorage.setItem(key,data),[MATCH_STORAGE_KEY,JSON.stringify(match)]);
  await page.reload();
  await resume(page);
  return match;
}
async function tapSite(page:Page,site:Site,touch:boolean) {
  const canvas=page.locator('canvas[data-camera-pose]');
  const box=(await canvas.boundingBox())!;
  const camera=await displayedCamera(canvas,box.width,box.height);
  const spot=sitePoint(site), v=new Vector3(spot.x,.16,spot.z).project(camera);
  const x=box.x+(v.x+1)*box.width/2, y=box.y+(1-v.y)*box.height/2;
  if(touch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
}

test('field notes follow a public site, survive reopening and can be erased independently',async({page})=>{
  const match=await open(page);
  const read=(key:string)=>page.evaluate(k=>localStorage.getItem(k),key);
  const before=await read(MATCH_STORAGE_KEY);
  const notes=notebookKey(match.localGameId);
  const book=page.getByRole('dialog',{name:'作戦帳'});
  await button(page,'作戦帳').click();
  await expect(book.locator('[data-side=enemy]')).toHaveCount(23);
  await book.locator('[data-site=B5]').click();
  await expect(book.locator('.fact')).toContainText('突破口');
  await expect(book.locator('.deduction')).toContainText('16 → 14');
  await button(page,'大将と予想').click();
  await button(page,'重要駒の疑い').click();
  await button(page,'陽動').click();
  await book.getByLabel('推理メモ').fill('橋の守り');
  await expect(book.getByRole('status')).toContainText('保存済み');
  await button(page,'盤上の印 ON').click();
  await button(page,'作戦帳を閉じる').click();
  expect(await read(MATCH_STORAGE_KEY)).toBe(before);
  expect(await read(notes)).not.toContain('local-2-');
  await page.reload();
  await resume(page);
  await button(page,'作戦帳').click();
  await button(page,'盤上の印 OFF').click();
  await expect(book.getByLabel('推理メモ')).toHaveValue('橋の守り');
  await expect(button(page,'大将と予想')).toHaveAttribute('aria-pressed','true');
  await button(page,'スパイと予想').click();
  await expect(book.getByLabel('駒種の予想')).toHaveValue('spy');
  await button(page,'推理を解除').click();
  await expect(button(page,'陽動')).toHaveAttribute('aria-pressed','true');
  await button(page,'陽動').click();
  await button(page,'作戦帳を閉じる').click();
  expect(await read(notes)).toBeNull();
  expect(await read(MATCH_STORAGE_KEY)).toBe(before);
});

test('focus without native fullscreen keeps pending selection on rotation and returns control after combat',async({page,isMobile})=>{
  await page.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}));
  await page.setViewportSize({width:320,height:568});
  await open(page);
  const canvas=page.locator('canvas');
  const initial=await canvas.getAttribute('data-camera-pose');
  await button(page,'盤面を拡大').click();
  await expect(canvas).not.toHaveAttribute('data-camera-pose',initial!);
  await tapSite(page,'B4',!!isMobile);
  await expect(canvas).toHaveAttribute('data-selected-site','B4');
  await tapSite(page,'B5',!!isMobile);
  await expect(canvas).toHaveAttribute('data-pending-site','B5');
  await page.setViewportSize({width:568,height:320});
  await expect(canvas).toHaveAttribute('data-pending-site','B5');
  await expect(button(page,'確定して実行')).toBeInViewport({ratio:1});
  await button(page,'確定して実行').click();
  const count=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)!).game.moveCount,MATCH_STORAGE_KEY);
  await expect.poll(count).toBe(2);
  await expect(button(page,'作戦帳')).toBeEnabled();
  await button(page,'盤面を元に戻す').click();
  await expect(page.locator('.board-focus')).toHaveCount(0);
  expect(await count()).toBe(2);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
