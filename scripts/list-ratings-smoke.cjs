const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright'),assert=require('node:assert/strict')
const api='https://kurd8a9bz9.execute-api.us-east-1.amazonaws.com',app=process.env.APP_URL||'http://localhost:5194',holds=require('../src/data/walls/2026-11-v10/holds.json')
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']})
 try{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 let communityCalls=0,high=5
 const records=()=>[ ['high','Top route',high,2],['low','Low route',2,1],['none','Unrated route',null,0] ].map(([id,name,ratingAverage,ratingCount])=>({id,name,ratingAverage,ratingCount,commentCount:0,grade:'V4',setter:'Tester',wallVersionId:'2026-11-v10',createdAt:'2026-12-10',revision:1,holds:[{holdId:holds[0].id,role:'start'},{holdId:holds[1].id,role:'finish'}]}))
 await context.route(api+'/**',async route=>{
  const req=route.request(),url=new URL(req.url()),path=url.pathname;assert.equal(req.method(),'GET','Read-only fixture')
  const send=(status,json)=>route.fulfill({status,json})
  if(path.endsWith('/community')){communityCalls++;return send(200,{ratingAverage:high,ratingCount:2,commentCount:0,comments:[]})}
  if(path==='/v1/problems/high')return send(200,records()[0])
  if(path.endsWith('/sends')||path.endsWith('/versions'))return send(200,{items:[]})
  if(path.endsWith('/problems'))return send(200,{items:records()})
  return send(404,{error:'Unexpected fixture path '+path})
 })
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message))
 await page.goto(app);await page.getByRole('button',{name:'Explore routes',exact:true}).click()
 const drawer=page.locator('#routes-drawer'),top=drawer.locator('.problem-card').filter({hasText:'Top route'})
 await top.locator('.route-rating').getByText('★ 5.0',{exact:true}).waitFor();assert.equal(communityCalls,0)
 await drawer.getByRole('button',{name:'Filters',exact:true}).click();await drawer.getByLabel('Sort by',{exact:true}).selectOption('stars-desc')
 assert((await drawer.locator('.problem-card').first().textContent()).includes('Top route'));assert.equal(communityCalls,0)
 high=4;await drawer.getByRole('button',{name:'Refresh',exact:true}).click();await top.locator('.route-rating').getByText('★ 4.0',{exact:true}).waitFor();assert.equal(communityCalls,0)
 await top.click();await page.locator('.selected-route-rating').filter({hasText:'★ 4.0 (2)'}).waitFor();assert(communityCalls>=1&&communityCalls<=2,'Only detail activity loads; development StrictMode may mount twice')
 assert.deepEqual(errors,[]);console.log('PASS: list ratings immediately from route payload, correct star sorting/refresh, zero list community requests, and detail rating summary.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
