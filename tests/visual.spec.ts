import { expect, test } from '@playwright/test';
import { defaultPlacement } from '../src/dev/fixtures';
import { startGame } from '../src/game/game';
import { createSavedMatch, MATCH_STORAGE_KEY } from '../src/save/match';
import { toBattlefieldView } from '../src/battlefield3d/state';
import { INTELLIGENCE_KEY } from '../src/ui/Intelligence';
import { openExtras } from './mobileControls';

test.use({launchOptions:{args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-webgpu']}});
const entry=process.env.BATTLEFIELD_TEST_URL ?? '/';
const initial = defaultPlacement(2);
const swapped = initial.map(p=>({...p,type:p.type==='general'?'spy' as const:p.type==='spy'?'general' as const:p.type}));

test('the playtest release matches the tab, home screen, footer and war room', async ({ page }) => {
  const release = 'v4.0';
  await page.goto(entry);
  await expect(page).toHaveTitle(`軍人将棋 ${release} テストプレイ版 | Military Chess`);
  const badge = page.locator('.muster .eyebrow');
  await expect(badge).toHaveText(`${release} テストプレイ版`);
  for (const [width, height] of [[320, 568], [667, 375], [1366, 768]]) {
    await page.setViewportSize({width, height});
    await expect(badge).toBeInViewport({ratio:1});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await expect(page.locator('.app-shell > footer span')).toHaveText(/^v4\.0 テストプレイ版( · [a-f0-9]{8})?$/i);
  await page.getByRole('button', {name:/作戦本部/}).click();
  await expect(page.locator('.war-banner small')).toContainText(release);
});

test('the short title keeps both help routes in view and defers the atlas until play', async ({page}) => {
  await page.setViewportSize({width:320,height:568});
  const sheetRequests:string[] = [];
  page.on('request', request => {
    if (request.url().includes('anime-board-v1/')) sheetRequests.push(request.url());
  });
  await page.goto(entry);
  await page.locator('.title-scene img').evaluateAll(images =>
    Promise.all(images.map(image => (image as HTMLImageElement).decode())));
  for (const name of ['コンピューターと対戦', '遊び方', '駒図鑑']) {
    await expect(page.getByRole('button',{name:new RegExp(name)})).toBeInViewport({ratio:1});
  }
  expect(sheetRequests).toEqual([]);
  await page.setViewportSize({width:844,height:390});
  await page.getByRole('button',{name:/コンピューターと対戦/}).click();
  await page.getByRole('button',{name:/^かんたん/}).click();
  const canvas=page.locator('canvas[data-camera-pose]').first();
  await expect(canvas).toHaveAttribute('data-label-density','phone');
  await expect(canvas).toBeInViewport({ratio:1});
  await expect.poll(()=>new Set(sheetRequests).size).toBe(17);
  expect(sheetRequests).toHaveLength(17);
});

test('the public guide can be operated by keyboard and respects reduced motion',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto(entry);
  await page.getByRole('button',{name:'駒図鑑'}).press('Enter');
  await expect(page.locator('.field-guide nav button')).toHaveCount(16);
  await page.getByRole('button',{name:'飛行機',exact:true}).press('Space');
  await expect(page.locator('.movement-map .reachable')).toHaveCount(9);
  await expect(page.getByText('動きを減らす設定で静止中')).toBeVisible();
  await page.getByRole('button',{name:'地雷',exact:true}).press('Enter');
  await expect(page.locator('.movement-map')).toHaveAccessibleName('移動不可');
  await expect(page.locator('.guide-matchups')).toContainText('守るとき');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('a failed atlas rebuilds the whole set as selectable figures without losing a turn',async({page})=>{
  await page.route('**/anime-board-v1/general.webp',route=>route.abort());
  await page.addInitScript(({key,data})=>localStorage.setItem(key,data),
    {key:MATCH_STORAGE_KEY,data:JSON.stringify(createSavedMatch(startGame(defaultPlacement(1),initial,1),'normal',9750))});
  await page.goto(entry);
  await page.getByRole('button',{name:'続きから'}).click();
  const canvas=page.locator('canvas[data-camera-pose]').first();
  await expect(canvas).toHaveAttribute('data-characters','models');
  await expect(page.locator('.battlefield-sr li')).toHaveCount(46);
  await page.getByRole('button',{name:'全景',exact:true}).click();
  await expect(canvas).toHaveAttribute('data-camera-preset','full');
  await expect(page.locator('.battlefield-header')).toContainText('あなたの手番');
});

test('two hidden armies give the same drawn frame, requests, accessible board and adviser',async({context},info)=>{
  test.setTimeout(60000);
  const games=[initial,swapped].map(pieces=>startGame(defaultPlacement(1),pieces,1));
  expect(games[0]).not.toEqual(games[1]);
  expect(toBattlefieldView(games[0],1)).toEqual(toBattlefieldView(games[1],1));
  const runs=[];
  for(const [i,game] of games.entries()){
    const page=await context.newPage();
    await page.emulateMedia({reducedMotion:'reduce'});
    const assets:string[]=[],logs:string[]=[];
    page.on('request',r=>{if(/\.webp|\.mp3/.test(r.url()))assets.push(new URL(r.url()).pathname);});
    page.on('console',msg=>{if(msg.type()==='log'||msg.type()==='error')logs.push(msg.text());});
    await page.addInitScript(({key,data,adviser})=>{
      localStorage.setItem(key,data);
      localStorage.setItem(adviser,'false');
    },{key:MATCH_STORAGE_KEY,adviser:INTELLIGENCE_KEY,data:JSON.stringify(createSavedMatch(game,'normal',9750))});
    await page.goto(entry);
    await page.getByRole('button',{name:'続きから'}).click();
    const canvas=page.locator('canvas[data-camera-pose]').first();
    await expect(canvas).toHaveAttribute('data-characters','anime-board-v1');
    await expect(page.locator('.battlefield-sr li')).toHaveCount(46);
    await expect(page.locator('.battlefield-sr li').filter({hasText:'敵軍 不明'})).toHaveCount(23);
    await expect(page.getByRole('button',{name:'戦史再現'})).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('anime-board-v1/')).length)).toBeGreaterThanOrEqual(17);
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>document.querySelector('canvas')?.dataset.cameraPreset==='top');
    await page.mouse.move(0,0);
    await page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    const pixels=await canvas.screenshot({path:info.outputPath('public-'+i+'.png')});
    await openExtras(page);
    await page.getByRole('button',{name:'AI参謀 ONにする'}).click();
    await expect(page.locator('.intelligence-cards')).toBeVisible();
    const dom=await page.locator('.battlefield-panel').evaluate(el=>el.outerHTML);
    expect(dom).not.toContain('local-2-');
    expect(assets.filter(path=>path.endsWith('.mp3'))).toHaveLength(0);
    runs.push({dom,logs,assets,pixels});
    await page.close();
  }
  expect(runs[1].assets).toEqual(runs[0].assets);
  expect(runs[1].logs).toEqual(runs[0].logs);
  expect(runs[1].dom).toBe(runs[0].dom);
  expect(runs[1].pixels.equals(runs[0].pixels)).toBe(true);
});
