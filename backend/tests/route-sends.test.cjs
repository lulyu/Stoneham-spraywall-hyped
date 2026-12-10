const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto')
const sdk=require('@aws-sdk/lib-dynamodb'),{Memory}=require('./helpers/memory.cjs')
process.env.DYNAMODB_TABLE='route-sends-test'
let memory
sdk.DynamoDBDocumentClient.from=()=>({send:command=>{
 if(command.constructor.name==='GetCommand'&&command.input.Key.sk==='ACCESS')return {}
 if(command.constructor.name==='TransactWriteCommand'&&command.input.TransactItems.every(a=>a.Update?.Key.pk.startsWith('QUOTA#')))return {}
 return memory.send(command)
}})
const {handler}=require('../dist/test-handler.cjs')
const data=r=>JSON.parse(r.body)
const request=(method,path,body,user,admin=false,cursor)=>handler({rawPath:path,body:body===undefined?undefined:JSON.stringify(body),queryStringParameters:cursor?{cursor}:{},requestContext:{requestId:'route-sends',http:{method,path},...(user?{authorizer:{jwt:{claims:{sub:user,'cognito:groups':admin?'["admins"]':'[]'}}}}:{})}})
const get=(id='p1',cursor)=>request('GET','/v1/problems/'+id+'/sends',undefined,undefined,false,cursor)
const log=(user='alice')=>request('POST','/v1/problems/p1/sends',undefined,user)
const migration=(dryRun=true,cursor,user='admin',admin=true)=>request('POST','/v1/admin/community/backfill',{kind:'route-sends',dryRun,...(cursor?{cursor}:{})},user,admin)
const oldSend=(user,id='p1')=>({pk:'USER#'+user,sk:'SEND#'+id,entityType:'send',userId:user,problemId:id,sentAt:'2026-11-01T00:00:00Z',name:'Old name',grade:'V2',setter:'Guest',gsi1pk:'USER#'+user+'#SENDS',gsi1sk:'2026-11-01T00:00:00Z#'+id})
async function sweep(dryRun=true){let cursor,changed=0,pages=0;do{const r=await migration(dryRun,cursor);assert.equal(r.statusCode,200,r.body);const d=data(r);changed+=d.changed;pages++;cursor=d.nextCursor}while(cursor);return {changed,pages}}
beforeEach(()=>{
 memory=new Memory()
 for(const id of ['p1','p2'])memory.put({pk:'PROBLEM#'+id,sk:'META',entityType:'problem',id,name:'Route',grade:'V2',setter:'Tester',wallVersionId:'2026-11-v10',holds:[],revision:1})
 memory.put({pk:'USER#alice',sk:'PROFILE',displayName:'Alice',bio:'Private bio',email:'private@example.com'})
})
test('public route send list is empty initially; authenticated writes are atomic and idempotent',async()=>{
 assert.deepEqual(data(await get()).items,[])
 const first=data(await log()),second=data(await log());assert.deepEqual(first,second)
 const rows=[...memory.rows.values()];assert.equal(rows.filter(r=>r.entityType==='send').length,1);assert.equal(rows.filter(r=>r.entityType==='route-send').length,1)
 assert.equal(first.sender.name,'Alice');assert.equal(data(await get()).items.length,1)
 const canonical=structuredClone(memory.get('USER#alice','SEND#p1'))
 memory.put({...memory.get('USER#alice','PROFILE'),displayName:'Updated Alice'})
 const result=await get();assert.equal(data(result).items[0].name,'Updated Alice');assert.deepEqual(memory.get('USER#alice','SEND#p1'),canonical)
 for(const privateField of ['userId','email','bio','sentAt'])assert(!result.body.includes(privateField))
 assert.equal((await request('POST','/v1/problems/p1/sends')).statusCode,401)
})
test('simultaneous sends create one canonical record and pointer without resetting sentAt',async()=>{
 const replies=await Promise.all(Array.from({length:6},()=>log()));assert(replies.every(r=>r.statusCode===200),replies.map(r=>r.body).join('\n'))
 assert.equal(new Set(replies.map(r=>data(r).sentAt)).size,1);assert.equal(data(await get()).items.length,1)
})
test('backfill follows empty scan pages; dry run preserves data, apply preserves canonical records and converges',async()=>{
 for(let i=0;i<60;i++)memory.put({pk:'AAA#'+i,sk:'META',entityType:'unrelated'})
 for(let i=0;i<21;i++)memory.put(oldSend('user-'+i))
 const before=structuredClone([...memory.rows.values()]);const dry=await sweep();assert.equal(dry.changed,21);assert(dry.pages>1);assert.deepEqual([...memory.rows.values()],before)
 assert.equal((await sweep(false)).changed,21);assert.equal((await sweep()).changed,0)
 for(const original of before)assert.deepEqual(memory.get(original.pk,original.sk),original)
 assert.equal((await migration(false,undefined,'ordinary',false)).statusCode,403)
 assert.equal((await migration(false,undefined,null,false)).statusCode,401)
})
test('route pagination is bounded, cross-route cursors rejected and stale pointers cannot leak senders',async()=>{
 for(let i=0;i<21;i++)memory.put(oldSend('user-'+i));await sweep(false)
 const first=data(await get());assert.equal(first.items.length,20);assert(first.nextCursor)
 const cursorRaw=Buffer.from(first.nextCursor,'base64url').toString();assert(!cursorRaw.includes('user-'))
 assert.equal(data(await get('p1',first.nextCursor)).items.length,1);assert.equal((await get('p2',first.nextCursor)).statusCode,400)
 const ptr=[...memory.rows.values()].find(r=>r.entityType==='route-send'&&r.sk==='SEND#'+first.items[0].id);memory.rows.delete('USER#'+ptr.userId+'|SEND#p1')
 assert.equal(data(await get()).items.length,19)
 memory.put({...memory.get('PROBLEM#p1','META'),hidden:true});assert.equal((await get()).statusCode,404)
})
test('pointer conflicts cannot leave a newly written canonical send behind',async()=>{
 const hash=createHash('sha256').update('alice').digest('hex')
 memory.put({pk:'PROBLEM#p1',sk:'SEND#'+hash,entityType:'unexpected'})
 assert.equal((await log()).statusCode,409);assert.equal(memory.get('USER#alice','SEND#p1'),undefined)
})
