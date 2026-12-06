import {test,expect,type Page} from '@playwright/test'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {newGame,assign} from '../src/engine'
import {DAY_MS} from '../src/model'

async function create(page:Page,name='새벽의 횃불') {
  await page.goto('/')
  await page.getByLabel('길드 이름').fill(name)
  await page.getByRole('button',{name:'길드 창립'}).click()
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible()
  await page.getByRole('button',{name:'정지',exact:true}).click()
}
const tab=(page:Page,name:string)=>page.getByRole('navigation').getByRole('button',{name,exact:true})
async function controlled(page:Page) {
  await page.evaluate(async()=>{
    await navigator.serviceWorker.ready
    if(navigator.serviceWorker.controller) return
    await new Promise<void>(resolve=>navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true}))
  })
}
test('모바일 배속·파견·탭·스크린샷',async({page})=>{
  await create(page)
  await expect(page.getByRole('button',{name:'정지',exact:true})).toHaveAttribute('aria-pressed','true')
  await mkdir('docs/screenshots',{recursive:true})
  await page.screenshot({path:'docs/screenshots/guild.png'})
  await tab(page,'모험가').click()
  await page.locator('summary').filter({hasText:'아델'}).click()
  await expect(page.getByText('일일 급여 10 G').first()).toBeVisible()
  await page.screenshot({path:'docs/screenshots/adventurers.png'})
  await tab(page,'의뢰').click()
  await page.screenshot({path:'docs/screenshots/quests.png'})
  await page.getByRole('button',{name:'파견 준비'}).first().click()
  await page.getByRole('checkbox',{name:/아델/}).check()
  await expect(page.getByText('예상 성공률')).toBeVisible()
  await page.getByRole('button',{name:'파견 확정'}).click()
  await expect(page.getByText('아델 · 균형')).toBeVisible()
  await tab(page,'재정').click()
  await expect(page.getByText('길드 창립 자금')).toBeVisible()
  await page.screenshot({path:'docs/screenshots/finance.png'})
  await tab(page,'기록').click()
  await expect(page.getByRole('heading',{name:'추모 기록'})).toBeVisible()
  await page.screenshot({path:'docs/screenshots/records.png'})
  for(const width of [320,360,412,480]) {
    await page.setViewportSize({width,height:915})
    for(const name of ['길드','모험가','의뢰','재정','기록']) {
      await tab(page,name).click()
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    }
  }
})
test('IndexedDB 복원, JSON 내보내기·거부·확인 후 복원',async({page})=>{
  await create(page,'복원할 길드')
  await page.reload()
  await expect(page.getByRole('heading',{name:'복원할 길드'})).toBeVisible()
  const downloadPromise=page.waitForEvent('download')
  await page.getByRole('button',{name:'JSON 백업 저장'}).click()
  const download=await downloadPromise
  const raw=await readFile((await download.path())!,'utf8')
  const file=page.locator('input[type=file]')
  await file.setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{}')})
  await expect(page.getByRole('status')).toContainText('백업')
  await file.setInputFiles({name:'guild.json',mimeType:'application/json',buffer:Buffer.from(raw.replace('복원할 길드','복원된 길드'))})
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').getByRole('button',{name:'백업 불러오기'}).click()
  await expect(page.getByRole('heading',{name:'복원된 길드'})).toBeVisible()
})
test('저장된 미접속 처리와 재시작 시 중복 적용 방지',async({page})=>{
  await create(page)
  const save=newGame('미접속 길드',Date.now()-DAY_MS,731)
  assign(save,save.quests[0].id,save.roster.map(a=>a.id),'균형')
  await page.evaluate(async(state)=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const open=indexedDB.open('adventurers-guild-manager',1)
      open.onsuccess=()=>resolve(open.result)
      open.onerror=()=>reject(open.error)
    })
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction('guild','readwrite')
      tx.objectStore('guild').put({revision:1,state},'save')
      tx.oncomplete=()=>resolve()
      tx.onerror=()=>reject(tx.error)
    })
    db.close()
  },save)
  await page.reload()
  await expect(page.getByRole('heading',{name:'미접속 보고서'})).toBeVisible()
  await expect(page.getByText(/완료 1건 · 성공/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading',{name:'미접속 길드'})).toBeVisible()
  await expect(page.getByRole('heading',{name:'미접속 보고서'})).toHaveCount(0)
  await tab(page,'기록').click()
  await expect(page.locator('summary').filter({hasText:'완료 1건'})).toBeVisible()
})
test('설치 가능한 manifest와 네트워크 차단 중 오프라인 플레이',async({page,context,request})=>{
  await create(page)
  await controlled(page)
  const manifest=await (await request.get('/manifest.webmanifest')).json()
  expect(manifest.display).toBe('standalone')
  for(const icon of manifest.icons) expect((await request.get(icon.src.slice(1))).ok()).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading',{name:'새벽의 횃불'})).toBeVisible()
  await tab(page,'의뢰').click()
  await page.getByRole('button',{name:'파견 준비'}).first().click()
  await page.getByRole('checkbox',{name:/아델/}).check()
  await page.getByRole('button',{name:'파견 확정'}).click()
  await expect(page.getByText('아델 · 균형')).toBeVisible()
  await page.reload()
  await expect(page.getByText('아델 · 균형')).toBeVisible()
})
test('새 서비스 워커 활성화 및 업데이트 후 기존 저장 유지',async({page})=>{
  await create(page,'업데이트 길드')
  await controlled(page)
  const original=await readFile('dist/sw.js','utf8')
  try {
    await writeFile('dist/sw.js',original.replace(/guild-[0-9a-f]{16}/,'guild-test-update'))
    await page.evaluate(async()=>{const registration=await navigator.serviceWorker.ready;await registration.update()})
    await expect(page.getByRole('button',{name:'업데이트',exact:true})).toBeVisible()
    await Promise.all([page.waitForEvent('load'),page.getByRole('button',{name:'업데이트',exact:true}).click()])
    await expect(page.getByRole('heading',{name:'업데이트 길드'})).toBeVisible()
    expect(await page.evaluate(()=>caches.keys())).toContain('guild-test-update')
  } finally {await writeFile('dist/sw.js',original)}
})
