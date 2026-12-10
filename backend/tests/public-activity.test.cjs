const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict')
const sdk=require('@aws-sdk/lib-dynamodb'),{Memory}=require('./helpers/memory.cjs')
process.env.DYNAMODB_TABLE='public-activity-test'
let memory
sdk.DynamoDBDocumentClient.from=()=>({send:command=>memory.send(command)})
const {handler}=require('../dist/test-handler.cjs')
const request=(section,cursor,anchor='/v1/problems/anchor/creator-profile')=>handler({rawPath:anchor,queryStringParameters:{...(section?{section}:{}),...(cursor?{cursor}:{})},requestContext:{requestId:'public-activity',http:{method:'GET',path:anchor}}})
const data=r=>JSON.parse(r.body)
const route=(id,ownerId='alice')=>({pk:'PROBLEM#'+id,sk:'META',entityType:'problem',id,name:'Current '+id,grade:'V5',ownerId,createdAt:'2026-12-01',holds:[]})
const add=(id,index)=>{
 memory.put(route(id));memory.put({pk:'PROBLEM#'+id,sk:'OWNER',problemId:id,gsi1pk:'USER#alice#ROUTES',gsi1sk:'PROBLEM#2026-12-'+String(index).padStart(2,'0')+'#'+id})
 memory.put({pk:'USER#alice',sk:'SEND#'+id,entityType:'send',userId:'alice',problemId:id,sentAt:'2026-12-'+String(index).padStart(2,'0'),name:'Stale name',grade:'V1',gsi1pk:'USER#alice#SENDS',gsi1sk:'2026-12-'+String(index).padStart(2,'0')+'#'+id})
}
beforeEach(()=>{
 memory=new Memory();memory.put(route('anchor'));memory.put(route('other','bob'))
 memory.put({pk:'PROBLEM#anchor',sk:'COMMENT#c1',entityType:'comment',id:'c1',userId:'alice',author:'Alice'})
 memory.put({pk:'USER#alice',sk:'PROFILE',displayName:'Alice',bio:'Public bio',email:'private@example.com'})
})
test('anonymous creator and comment profiles list current route names and grades newest first',async()=>{
 add('old',1);add('new',2)
 for(const section of ['sends','routes'])for(const anchor of ['/v1/problems/anchor/creator-profile','/v1/problems/anchor/comments/c1/author-profile']){
  const r=await request(section,undefined,anchor);assert.equal(r.statusCode,200,r.body)
  assert.deepEqual(data(r).items.map(({id,name,grade})=>({id,name,grade})),[{id:'new',name:'Current new',grade:'V5'},{id:'old',name:'Current old',grade:'V5'}])
  for(const field of ['userId','email','bio','sentAt','ownerId'])assert(!r.body.includes(field))
 }
 assert(!memory.calls.some(c=>['ScanCommand','PutCommand','UpdateCommand','TransactWriteCommand'].includes(c.kind)))
})
test('bounded pagination rejects cross-author, cross-section and cross-anchor cursors',async()=>{
 for(let i=1;i<=21;i++)add('r'+i,i)
 const first=data(await request('sends'));assert.equal(first.items.length,20);assert(first.nextCursor)
 assert.equal(data(await request('sends',first.nextCursor)).items.length,1)
 assert(!Buffer.from(first.nextCursor,'base64url').toString().includes('alice'))
 assert.equal((await request('routes',first.nextCursor)).statusCode,400)
 assert.equal((await request('sends',first.nextCursor,'/v1/problems/other/creator-profile')).statusCode,400)
 assert.equal((await request('sends',first.nextCursor,'/v1/problems/anchor/comments/c1/author-profile')).statusCode,400)
 assert.equal((await request('unknown')).statusCode,400)
})
test('hidden/missing routes, stale ownership and deleted sends are excluded',async()=>{
 add('hidden',1);add('gone',2);add('changed',3);add('deleted-send',4)
 memory.put({...route('hidden'),hidden:true});memory.rows.delete('PROBLEM#gone|META');memory.put(route('changed','bob'))
 memory.put({...memory.get('USER#alice','SEND#deleted-send'),deleted:true})
 assert.deepEqual(data(await request('routes')).items.map(r=>r.id),['deleted-send'])
 assert.deepEqual(data(await request('sends')).items.map(r=>r.id),['changed'])
})
test('private history remains protected and unavailable profile anchors cannot expose activity',async()=>{
 add('visible',1)
 for(const path of ['/v1/me/sends','/v1/me/problems'])assert.equal((await request(undefined,undefined,path)).statusCode,401)
 memory.put({...route('anchor'),hidden:true});assert.equal((await request('sends')).statusCode,404)
 assert.equal((await request('sends',undefined,'/v1/problems/anchor/comments/c1/author-profile')).statusCode,404)
 memory.put(route('anchor'));memory.put({pk:'PROBLEM#anchor',sk:'COMMENT#c1',userId:'alice',deleted:true})
 assert.equal((await request('routes',undefined,'/v1/problems/anchor/comments/c1/author-profile')).statusCode,404)
})
