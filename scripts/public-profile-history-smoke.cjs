const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright'),assert=require('node:assert/strict')
const api='https://kurd8a9bz9.execute-api.us-east-1.amazonaws.com',app=process.env.APP_URL||'http://localhost:5197',holds=require('../src/data/walls/2026-11-v10/holds.json')
const route={id:'profile-preview',name:'Preview route',grade:'V4',setter:'Alex Mohamed',ownerId:'alex',ratingAverage:null,ratingCount:0,commentCount:0,wallVersionId:'2026-11-v10',createdAt:'2026-12-10',holds:[{holdId:holds[0].id,role:'start'},{holdId:holds[1].id,role:'finish'}]}
const sends=[{id:'preach',name:'Preach it',grade:'V6'},{id:'gerd',name:'G.E.R.D',grade:'V6'},{id:'oof',name:'Oof',grade:'V7'},{id:'squiz',name:'Squiz',grade:'V5'},{id:'ethics',name:'Root of Ethics trainer',grade:'V8'},{id:'furst',name:'Furst First',grade:'V3'}]
const routes=[{id:'carjack-v3',name:'Carjack Fever V3',grade:'V7',familyId:'carjack',version:3},{id:'jazz',name:'Jazz Trap',grade:'V6'},{id:'eleventh',name:'11th hour',grade:'V7'},{id:'carjack-v2',name:'Carjack Fever V2',grade:'V7',familyId:'carjack',version:2},{id:'oof',name:'Oof',grade:'V7'},{id:'ethics',name:'Root of Ethics trainer',grade:'V8'}]
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']})
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2})
  let activityCalls=0,mode='normal'
  await context.route(api+'/**',async r=>{
   const req=r.request(),url=new URL(req.url()),path=url.pathname;assert.equal(req.method(),'GET','Fixture must not write production records')
   const send=(status,json)=>r.fulfill({status,json})
   if(path.endsWith('/creator-profile')||path.endsWith('/author-profile')){
    const section=url.searchParams.get('section')
    if(!section)return send(200,{displayName:'Alex Mohamed',bio:"Almost an old man. Crimpin’ and high steppin’ extraordinaire."})
    activityCalls++
    if(mode==='failure'&&section==='routes')return send(503,{error:'Temporary route history failure'})
    if(mode==='empty')return send(200,{items:[]})
    if(mode==='short')return send(200,{items:(section==='sends'?sends:routes).slice(0,1)})
    if(url.searchParams.has('cursor'))return send(200,{items:[{id:'last',name:'A very long route name that wraps naturally with its grade',grade:'V10+'},{id:'last-hidden',name:'Last route',grade:'V2'}]})
    return send(200,{items:section==='sends'?sends:routes,nextCursor:'next-'+section})
   }
   if(/^\/v1\/problems\/[^/]+$/.test(path)){const id=path.split('/').at(-1),entry=[...sends,...routes].find(item=>item.id===id);return send(200,{...route,...entry,id})}
   if(path.endsWith('/community'))return send(200,{ratingAverage:null,ratingCount:0,commentCount:1,comments:[{id:'c1',text:'Nice movement!',author:'Alex Mohamed',hasAuthorProfile:true,createdAt:'2026-12-10'}]})
   if(path.endsWith('/sends')||path.endsWith('/versions'))return send(200,{items:[]})
   return send(200,{items:[route]})
  })
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message))
  await page.goto(app+'/?route='+route.id);await page.getByRole('heading',{name:'Preview route',exact:true}).waitFor()
  const buttons=page.getByRole('button',{name:'View profile: Alex Mohamed',exact:true});await buttons.first().waitFor();assert.equal(activityCalls,0)
  await buttons.first().click();const dialog=page.getByRole('dialog',{name:'Alex Mohamed',exact:true})
  const sendList=dialog.getByRole('region',{name:'Sends',exact:true}),routeList=dialog.getByRole('region',{name:'Routes',exact:true})
  await sendList.getByRole('link',{name:'Preach it (V6)',exact:true}).waitFor();await routeList.getByRole('link',{name:'Carjack Fever V3 (V7)',exact:true}).waitFor()
  for(const list of [sendList,routeList]){assert(await list.locator('.public-profile-route-links').evaluate(el=>el.clientHeight<=parseFloat(getComputedStyle(el).lineHeight)*2+1));assert((await list.locator('.public-profile-route-links').textContent()).includes('), '))}
  await page.screenshot({path:'/workspace/artifacts/public-profile-history/comma-collapsed-mobile.png'})
  await routeList.getByRole('button',{name:'More',exact:true}).click();assert.equal(await routeList.getByRole('link').count(),5);assert.equal(await routeList.getByRole('link',{name:/Carjack Fever V2/}).count(),0)
  await sendList.getByRole('button',{name:'More',exact:true}).click();assert.equal(await sendList.getByRole('link').count(),6)
  await page.waitForTimeout(250)
  await page.screenshot({path:'/workspace/artifacts/public-profile-history/comma-expanded-mobile.png'})
  await sendList.getByRole('button',{name:'Load more sends',exact:true}).click();await sendList.getByRole('link',{name:/A very long route/}).waitFor()
  for(const width of [320,390,980]){await page.setViewportSize({width,height:844});assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))}
  await page.setViewportSize({width:390,height:844});await sendList.getByRole('button',{name:'Less',exact:true}).click();await page.waitForTimeout(100);assert(await sendList.locator('.public-profile-route-links').evaluate(el=>el.clientHeight<=parseFloat(getComputedStyle(el).lineHeight)*2+1));assert(await sendList.locator('a[tabindex="-1"]').count()>0)
  await sendList.getByRole('link',{name:'Preach it (V6)',exact:true}).click();await page.waitForURL(/route=preach/)
  await page.goto(app+'/?route='+route.id);await page.getByRole('button',{name:'View profile: Alex Mohamed',exact:true}).last().click();await dialog.waitFor();await sendList.getByRole('link',{name:'Preach it (V6)',exact:true}).waitFor()
  await dialog.getByRole('button',{name:'Close profile',exact:true}).click()
  mode='short';await buttons.first().click();await sendList.getByRole('link',{name:'Preach it (V6)',exact:true}).waitFor();await routeList.getByRole('link',{name:'Carjack Fever V3 (V7)',exact:true}).waitFor();assert.equal(await dialog.getByRole('button',{name:'More',exact:true}).count(),0);await dialog.getByRole('button',{name:'Close profile',exact:true}).click()
  mode='empty';await buttons.first().click();await sendList.getByText('No sends logged yet.',{exact:true}).waitFor();await routeList.getByText('No routes set yet.',{exact:true}).waitFor();await dialog.getByRole('button',{name:'Close profile',exact:true}).click()
  mode='failure';await buttons.first().click();await routeList.getByRole('alert').waitFor();mode='normal';await routeList.getByRole('button',{name:'Retry routes',exact:true}).click();await routeList.getByRole('link',{name:'Carjack Fever V3 (V7)',exact:true}).waitFor()
  assert.deepEqual(errors,[]);console.log('PASS: lazy public activity, two visual lines of comma-separated links per section, independent More/Less, latest route families, pagination, working route URLs, creator/comment entry points, empty/retry and responsive layout.')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
