const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright'),assert=require('node:assert/strict'),fs=require('node:fs')
const api='https://kurd8a9bz9.execute-api.us-east-1.amazonaws.com',app=process.env.APP_URL||'http://localhost:5194'
const holds=require('../src/data/walls/2026-11-v10/holds.json')
const fixture={id:'send-list-preview',name:'Preview route',grade:'V8',setter:'Theo',ownerId:'theo',wallVersionId:'2026-11-v10',createdAt:'2026-11-27',updatedAt:'2026-11-27',revision:1,holds:holds.slice(10,15).map((h,i)=>({holdId:h.id,role:i===0?'start':i===4?'finish':'hold'}))}
const people=['Lu','Theo','Alex Mohamed','Nate Furst','Mu','Mike McAlary','Tristan Silerio'].map((name,i)=>({id:'sender-'+i,name}))
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']})
 try{
  for(const signedIn of [false,true]){
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2})
   if(signedIn)await context.addInitScript(()=>sessionStorage.setItem('oidc.user:https://cognito-idp.us-east-1.amazonaws.com/us-east-1_fvraMpcpi:537q15f8r1ppgtpucjoa5pad1r',JSON.stringify({access_token:'isolated-fixture',token_type:'Bearer',scope:'openid email profile stoneham-api/write',profile:{sub:'alice',name:'Alice'},expires_at:Math.floor(Date.now()/1000)+3600})))
   let mode='normal',sendWrites=0,sent=false
   await context.route(api+'/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname,send=(status,json)=>route.fulfill({status,json})
    if(req.method()!=='GET'){
     assert(signedIn&&req.method()==='POST'&&path.endsWith('/sends'),'Only isolated send fixture may write');sendWrites++;sent=true
     return send(200,{sentAt:'2026-12-10',sender:{id:'self',name:'Alice'}})
    }
    if(path==='/v1/me')return send(200,{userId:'alice',isAdmin:false})
    if(path==='/v1/me/profile')return send(200,{displayName:'Alice',bio:''})
    if(path.endsWith('/creator-profile'))return send(200,{displayName:'Theo',bio:''})
    if(path.endsWith('/community'))return send(200,{ratingAverage:4.5,ratingCount:2,commentCount:0,comments:[]})
    if(path.endsWith('/my-activity'))return send(200,{sent,rating:null,commentIds:[]})
    if(path==='/v1/problems/'+fixture.id+'/sends'){
     if(mode==='failure'){return send(503,{error:'Temporary send list failure'})}
     if(mode==='empty')return send(200,{items:[]})
     return send(200,url.searchParams.has('cursor')?{items:[people[0],{id:'last',name:'One more climber'}]}:{items:people,nextCursor:'next'})
    }
    if(path==='/v1/problems/'+fixture.id)return send(200,fixture)
    return send(200,{items:[fixture]})
   })
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message))
   await page.goto(app+'/?route='+fixture.id);const list=page.getByRole('region',{name:'Logged sends',exact:true});await list.getByRole('button',{name:'More',exact:true}).waitFor()
   assert.equal(await list.getByRole('button',{name:'More'}).getAttribute('aria-expanded'),'false')
   assert((await list.boundingBox()).y<(await page.getByRole('heading',{name:'Comments',exact:true}).boundingBox()).y)
   await page.waitForFunction(()=>document.querySelector('.wall-image')?.complete)
   if(!signedIn)await page.screenshot({path:'/workspace/artifacts/route-sends-preview/collapsed-mobile.png'})
   await list.getByRole('button',{name:'More',exact:true}).click();await list.getByRole('button',{name:'Load more sends',exact:true}).click();await list.locator('.route-sends-text').filter({hasText:'One more climber'}).waitFor()
   assert.equal((await list.locator('.route-sends-text').textContent()).match(/Lu/g).length,1)
   if(!signedIn)await page.screenshot({path:'/workspace/artifacts/route-sends-preview/expanded-mobile.png'})
   await list.getByRole('button',{name:'Less',exact:true}).click()
   for(const width of [320,390,573,980]){await page.setViewportSize({width,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.waitForTimeout(80);if(await list.getByRole('button',{name:'More',exact:true}).count()){await list.getByRole('button',{name:'More',exact:true}).click();assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await list.getByRole('button',{name:'Less',exact:true}).click()}}
   if(signedIn){await page.getByRole('button',{name:'Log send',exact:true}).click();await list.locator('.route-sends-text').filter({hasText:'Alice'}).waitFor();assert.equal(sendWrites,1);assert(await page.getByRole('button',{name:'Send logged',exact:true}).isDisabled())}
   else{
    mode='empty';await page.reload();await list.locator('.route-sends-text').filter({hasText:'Logged sends: No sends yet'}).waitFor();assert.equal(await list.getByRole('button',{name:'More',exact:true}).count(),0)
    mode='failure';await page.reload();await list.getByText('Temporary send list failure',{exact:false}).waitFor();mode='normal';await list.getByRole('button',{name:'Retry sends',exact:true}).click();await list.getByRole('button',{name:'More',exact:true}).waitFor();assert.equal(sendWrites,0)
   }
   assert.deepEqual(errors,[]);await context.close()
  }
  console.log('PASS: single-line collapse, More/Less, pagination/dedup, empty/retry, immediate logged sender despite stale list, responsive widths and isolated writes.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
