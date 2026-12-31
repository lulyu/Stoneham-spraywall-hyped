const {test,beforeEach}=require('node:test')
const assert=require('node:assert/strict')
const cog=require('@aws-sdk/client-cognito-identity-provider')
const db=require('@aws-sdk/lib-dynamodb')
const ses=require('@aws-sdk/client-sesv2')
process.env.DYNAMODB_TABLE='test'
process.env.COGNITO_USER_POOL_ID='pool'
process.env.SETUP_SENDER='no-reply@climbhyped.com'
let counts,rows,sends,dbDown
let user,row,code,updates,existing,blocked,deliveryError
const claims={sub:'alice',username:'Google_123',auth_time:Math.floor(Date.now()/1000)}
const password='Example-Test-42!'
function fail(){throw Object.assign(new Error(),{name:'ConditionalCheckFailedException'})}
beforeEach(()=>{
  counts=new Map(); rows=new Map(); sends=0; dbDown=false
  row={}; updates=[]; existing=true; blocked=false; deliveryError=false; code=undefined
  user={Username:'Google_123',Enabled:true,UserStatus:'EXTERNAL_PROVIDER',UserAttributes:[
    {Name:'sub',Value:'alice'}, {Name:'email',Value:'a@example.org'},
    {Name:'identities',Value:'[{"providerName":"Google"}]'},
  ]}
})
cog.CognitoIdentityProviderClient.prototype.send=async cmd=>{
  assert.equal(cmd.input.UserPoolId,'pool')
  const id = (cmd.input.Username || cmd.input.Filter || '').match(/guest[0-9]+/)?.[0]
  if(id){
    const guest={...user,Username:'Google_'+id,UserAttributes:[{Name:'sub',Value:id},{Name:'email',Value:id+'@example.org'},user.UserAttributes[2]]}
    return cmd instanceof cog.ListUsersCommand ? {Users:[guest]} : guest
  }
  if(cmd instanceof cog.ListUsersCommand)return {Users:existing?[user]:[]}
  assert.equal(cmd.input.Username,'Google_123')
  if(cmd instanceof cog.AdminGetUserCommand)return user
  updates.push(cmd)
  return {}
}
ses.SESv2Client.prototype.send=async cmd=>{
  sends++
  assert.equal(cmd.input.Destination.ToAddresses.length,1)
  assert.match(cmd.input.Destination.ToAddresses[0],/^(a|guest[0-9]+)@example.org$/)
  if(deliveryError)throw Error('private error a@example.org')
  code=cmd.input.Content.Simple.Body.Text.Data.match(/[0-9]{8}/)[0]
}
db.DynamoDBDocumentClient.from=()=>({send:async cmd=>{
  if(cmd instanceof db.GetCommand)return {Item:{banned:blocked}}
  if(cmd instanceof db.TransactWriteCommand){
    const [first,second]=cmd.input.TransactItems
    if(first.Update.Key.pk!=='QUOTA#SES')return {}
    if(dbDown)throw Error('quota unavailable')
    const q=first.Update, key=q.Key.sk, n=counts.get(key)??0
    assert.equal(q.ConditionExpression,'attribute_not_exists(#count) OR #count < :limit')
    assert.equal(q.UpdateExpression,'SET expiresAt = :ttl ADD #count :one')
    assert.equal(q.ExpressionAttributeValues[':one'],1)
    const pk=second.Update.Key.pk,v=second.Update.ExpressionAttributeValues
    const reasons=[n>=q.ExpressionAttributeValues[':limit'],rows.get(pk)?.sentAt>v[':cutoff']]
    if(reasons.some(Boolean))throw Object.assign(new Error(),{name:'TransactionCanceledException',
      CancellationReasons:reasons.map(b=>({Code:b?'ConditionalCheckFailed':'None'}))})
    counts.set(key,n+1)
    rows.set(pk,{sentAt:v[':now'],expiresAt:v[':end'],attempts:0,verifier:v[':hash']})
    if(pk==='PASSWORD#alice')row=rows.get(pk)
    return {}
  }
  assert(cmd instanceof db.UpdateCommand)
  const v=cmd.input.ExpressionAttributeValues
  assert.deepEqual(cmd.input.Key,{pk:'PASSWORD#alice',sk:'SETUP'})
  if(!(row.expiresAt>v[':now'])||!row.verifier)fail()
  if(v[':max']){
    if(row.attempts>=v[':max'])fail()
    return {Attributes:{attempts:++row.attempts}}
  }
  if(v[':hash']!==row.verifier)fail()
  delete row.verifier
  return {}
}})
const {passwordHandler,preSignup}=require('../dist/test-handler.cjs')
async function request(action,body={},identity=claims){
  const response=await passwordHandler({rawPath:'/v1/me/password/'+action,body:JSON.stringify(body),
    requestContext:{http:{method:'POST'},authorizer:{jwt:{claims:identity}}}})
  return {status:response.statusCode,...JSON.parse(response.body)}
}
test('setup ignores submitted target, requires a fresh Google identity and sends to the pool email',async()=>{
  for(const identity of [{},{...claims,auth_time:1},{...claims,username:'local'},{...claims,sub:'bob'}]){
    assert([401,409].includes((await request('code',{},identity)).status))
  }
  blocked=true
  assert.equal((await request('code')).status,403)
  assert.equal(code,undefined)
  blocked=false
  const {challenge}=await request('code',{email:'other@example.org'})
  assert.match(challenge,/^[a-f0-9]{64}$/)
  assert.equal((await request('code')).status,429)
  assert.equal(updates.length,0)
  const input={code,password,challenge,username:'other'}
  assert.equal((await request('confirm',{...input,password:'bad'})).status,400)
  const results=await Promise.all([request('confirm',input),request('confirm',input)])
  assert.deepEqual(results.map(x=>x.status).sort(),[200,400])
  assert.equal(updates.length,2)
  assert(updates[0] instanceof cog.AdminUpdateUserAttributesCommand)
  assert(updates[1] instanceof cog.AdminSetUserPasswordCommand)
  assert.equal(updates[1].input.Password,password)
  assert.equal(updates[1].input.Permanent,true)
  assert(!JSON.stringify(row).includes(password))
})
test('expired, changed, replayed or exhausted challenges cannot set a password',async()=>{
  const {challenge}=await request('code')
  const input={code,password,challenge}
  for(let i=0;i<5;i++)assert.equal((await request('confirm',{...input,code:'00000000'})).status,400)
  assert.equal((await request('confirm',input)).status,400)
  row.sentAt=0
  const fresh=await request('code')
  assert.equal((await request('confirm',input)).status,400)
  user.UserAttributes[1].Value='changed@example.org'
  assert.equal((await request('confirm',{challenge:fresh.challenge,code,password})).status,400)
  user.UserAttributes[1].Value='a@example.org'
  row.expiresAt=0
  assert.equal((await request('confirm',{challenge:fresh.challenge,code,password})).status,400)
  assert.equal(updates.length,0)
})
test('no password overwrite, no disabled accounts and no exposure of delivery errors',async()=>{
  user.UserStatus='CONFIRMED'
  assert.equal((await request('code')).status,409)
  user.UserStatus='EXTERNAL_PROVIDER';user.Enabled=false
  assert.equal((await request('code')).status,409)
  user.Enabled=true;deliveryError=true
  const result=await request('code')
  assert.equal(result.status,503)
  assert(!JSON.stringify(result).includes('private error'))
  assert.equal(updates.length,0)
})
test('self signup cannot claim an existing Google address or auto-confirm a new one',async()=>{
  const event={triggerSource:'PreSignUp_SignUp',userPoolId:'pool',request:{userAttributes:{email:'a@example.org'}},response:{}}
  await assert.rejects(preSignup(event),/sign in with Google/)
  existing=false
  assert.deepEqual((await preSignup(event)).response,{})
})

const guest=i=>request('code',{}, {...claims,sub:'guest'+i,username:'Google_guest'+i})
test('201 accounts compete for 200 shared SES slots and the next UTC day starts fresh',async t=>{
  t.mock.method(Date,'now',()=>Date.UTC(2026,0,1,23,59,59))
  const original=claims.auth_time
  t.after(()=>{claims.auth_time=original})
  claims.auth_time=Math.floor(Date.now()/1000)
  const results=await Promise.all(Array.from({length:201},(_,i)=>guest(i)))
  assert.equal(results.filter(r=>r.status===200).length,200)
  assert.match(results.find(r=>r.status===429).error,/midnight UTC/)
  assert.equal(sends,200)
  Date.now.mock.mockImplementation(()=>Date.UTC(2026,0,2))
  assert.equal((await guest(202)).status,200)
  assert.deepEqual([...counts.values()],[200,1])
})
test('cooldown does not spend a slot and rejected resend preserves a valid code',async()=>{
  const {challenge}=await request('code')
  assert.equal((await request('code')).status,429)
  assert.deepEqual([...counts.values()],[1])
  row.sentAt=0
  counts.set([...counts.keys()][0],200)
  assert.equal((await request('code')).status,429)
  assert.equal((await request('confirm',{code,password,challenge})).status,200)
  assert.equal(sends,1)
})
test('quota storage fails closed and ambiguous SES failures spend their slot',async()=>{
  dbDown=true
  assert.equal((await request('code')).status,503)
  assert.equal(sends,0)
  dbDown=false
  deliveryError=true
  assert.equal((await request('code')).status,503)
  assert.deepEqual([...counts.values()],[1])
  assert.equal(sends,1)
})
