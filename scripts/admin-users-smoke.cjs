const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright'),assert=require('node:assert/strict')
const api='https://kurd8a9bz9.execute-api.us-east-1.amazonaws.com',app=process.env.APP_URL||'http://localhost:5184'
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']})
 try{
  for(const admin of [true,false]){
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
   await context.addInitScript(()=>sessionStorage.setItem('oidc.user:https://cognito-idp.us-east-1.amazonaws.com/us-east-1_fvraMpcpi:537q15f8r1ppgtpucjoa5pad1r',JSON.stringify({access_token:'fixture',token_type:'Bearer',scope:'openid email profile stoneham-api/write',profile:{sub:'alice',name:'Alice'},expires_at:Math.floor(Date.now()/1000)+3600})))
   let overviewCalls=0,fail=true
   await context.route(api+'/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname
    assert.equal(req.method(),'GET','No production mutations in browser fixture')
    const send=(status,json)=>route.fulfill({status,json})
    if(path==='/v1/me')return send(200,{userId:'alice',isAdmin:admin})
    if(path==='/v1/me/profile')return send(200,{displayName:'Alice',bio:''})
    if(path==='/v1/admin/moderation'){
     assert(admin);assert.equal(url.searchParams.get('kind'),'overview');overviewCalls++
     if(fail){fail=false;return send(503,{error:'Temporary snapshot failure'})}
     return send(200,{registeredCount:2,accountsComplete:true,activityComplete:true,generatedAt:'2026-12-04T10:00:00Z',items:[{userId:'alice',displayName:'Alice',enabled:true,registeredAt:'2026-11-01',lastSeenAt:'2026-12-04',routes:3,comments:2,ratings:4,sends:5},{userId:'bob',displayName:'Bob',enabled:true,routes:0,comments:0,ratings:0,sends:0}]})
    }
    return send(200,{items:[]})
   })
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message))
   await page.goto(app);await page.getByLabel('Account menu',{exact:true}).click();await page.getByRole('button',{name:'Profile · Alice',exact:true}).click()
   const panel=page.getByRole('region',{name:'Admin users',exact:true})
   if(admin){
    await panel.getByRole('button',{name:'Admin · Users & activity',exact:true}).click();await panel.getByText('Temporary snapshot failure',{exact:true}).waitFor()
    await panel.getByRole('button',{name:'Refresh users',exact:true}).click();await panel.getByText('2 registered users',{exact:true}).waitFor()
    await panel.getByText('3 routes · 2 comments · 4 ratings · 5 sends',{exact:true}).waitFor();assert(await panel.getByText('Last seen: Not recorded yet',{exact:true}).isVisible());assert.equal(overviewCalls,2)
    for(const width of [320,390,980]){await page.setViewportSize({width,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))}
   }else{assert.equal(await panel.count(),0);assert.equal(overviewCalls,0)}
   assert.deepEqual(errors,[]);await context.close()
  }
  console.log('PASS: admin-only profile entry, lazy loading, retry, totals, unknown last seen, responsive layout, no writes.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
