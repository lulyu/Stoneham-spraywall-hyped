const {test,beforeEach}=require('node:test'),assert=require('node:assert/strict')
const sdk=require('@aws-sdk/lib-dynamodb'),cognito=require('@aws-sdk/client-cognito-identity-provider')
process.env.DYNAMODB_TABLE='admin-test';process.env.COGNITO_USER_POOL_ID='pool'
let reads,writes,seen,scanMode,clock=Date.now();Date.now=()=>clock
cognito.CognitoIdentityProviderClient.prototype.send=async command=>{
 reads++;assert.equal(command.input.UserPoolId,'pool')
 return command.input.PaginationToken?{Users:[{Attributes:[{Name:'sub',Value:'bob'},{Name:'name',Value:'Bob'}],Enabled:true,UserCreateDate:new Date('2026-11-02')}]}:{Users:[{Attributes:[{Name:'sub',Value:'alice'},{Name:'name',Value:'Account Alice'},{Name:'email',Value:'private@example.com'}],Enabled:true,UserCreateDate:new Date('2026-11-01')}],PaginationToken:'second'}
}
sdk.DynamoDBDocumentClient.from=()=>Object.assign(Object.create(sdk.DynamoDBDocumentClient.prototype),{send:async command=>{
 const p=command.input
 if(command instanceof sdk.UpdateCommand){
  writes++;assert.deepEqual(p.Key,{pk:'USER#alice',sk:'SEEN'});assert(p.ConditionExpression.includes('lastSeenAt < :cutoff'))
  if(seen&&seen>=p.ExpressionAttributeValues[':cutoff'])throw Object.assign(Error(),{name:'ConditionalCheckFailedException'})
  seen=p.ExpressionAttributeValues[':now'];return {}
 }
 if(command instanceof sdk.ScanCommand){
  reads++;assert.equal(p.ConsistentRead,true);assert(!p.ProjectionExpression.includes('text'))
  if(scanMode==='limit')return {Items:[],LastEvaluatedKey:{pk:'again',sk:String(reads)}}
  if(!p.ExclusiveStartKey)return {Items:[],LastEvaluatedKey:{pk:'empty',sk:'page'}}
  return {Items:[
   {pk:'USER#alice',sk:'PROFILE',displayName:'Profile Alice'},
   {pk:'USER#alice',sk:'SEEN',lastSeenAt:'2026-12-04T10:00:00.000Z'},
   {pk:'PROBLEM#p',sk:'META',entityType:'problem',ownerId:'alice',createdAt:'2026-11-01',updatedAt:'2026-12-01',hidden:true},
   {pk:'PROBLEM#p',sk:'OWNER',ownerId:'alice'},
   {pk:'PROBLEM#p',sk:'COMMENT#a',entityType:'comment',userId:'alice',createdAt:'2026-12-02'},
   {pk:'PROBLEM#p',sk:'COMMENT#deleted',entityType:'comment',userId:'alice',deleted:true,updatedAt:'2026-12-04'},
   {pk:'PROBLEM#p',sk:'RATING#alice',entityType:'rating',updatedAt:'2026-12-03'},
   {pk:'USER#alice',sk:'SEND#p',entityType:'send',sentAt:'2026-12-04'},
   {pk:'USER#missing',sk:'SEND#p',entityType:'send'},
  ]}
 }
 throw Error('Unexpected '+command.constructor.name)
}})
const {handler}=require('../dist/test-handler.cjs')
const request=(path='/v1/admin/moderation',user='admin',admin=true)=>handler({rawPath:path,queryStringParameters:{kind:'overview'},requestContext:{requestId:'test',http:{method:'GET',path},...(user?{authorizer:{jwt:{claims:{sub:user,'cognito:groups':admin?'["admins"]':'[]'}}}}:{})}})
beforeEach(()=>{reads=0;writes=0;seen=undefined;scanMode='normal';clock+=61_000})
test('overview rejects anonymous and ordinary users before reading private data',async()=>{
 assert.equal((await request(undefined,null)).statusCode,401);assert.equal((await request(undefined,'alice',false)).statusCode,403);assert.equal(reads,0)
})
test('follows account and empty scan pages; counts canonical records and omits private fields',async()=>{
 const r=await request();assert.equal(r.statusCode,200,r.body);const d=JSON.parse(r.body)
 assert.equal(d.registeredCount,2);assert(d.accountsComplete&&d.activityComplete);assert.equal(reads,4)
 const u=d.items.find(u=>u.userId==='alice');assert.deepEqual([u.routes,u.comments,u.ratings,u.sends],[1,1,1,1]);assert.equal(u.displayName,'Profile Alice');assert.equal(u.lastActivityAt,'2026-12-04');assert.equal(u.lastSeenAt,'2026-12-04T10:00:00.000Z')
 assert(!r.body.includes('private@example'));assert(!r.body.includes('pk'));assert.equal(writes,0)
 await request();assert.equal(reads,4,'cache avoids another scan')
})
test('bounded scan reports incomplete activity rather than exact counts',async()=>{
 scanMode='limit';const r=await request();const d=JSON.parse(r.body);assert.equal(r.statusCode,200);assert.equal(d.activityComplete,false);assert.equal(reads,12)
})
test('verified identity records server time with throttling without exposing presence publicly',async()=>{
 assert.equal((await request('/v1/me',null,false)).statusCode,401);assert.equal(writes,0)
 const first=await request('/v1/me','alice',false);assert.equal(first.statusCode,200);assert(seen);assert(!first.body.includes('lastSeen'))
 const before=seen;clock+=60_000;assert.equal((await request('/v1/me','alice',false)).statusCode,200);assert.equal(seen,before)
 clock+=16*60_000;await request('/v1/me','alice',false);assert.notEqual(seen,before)
})
