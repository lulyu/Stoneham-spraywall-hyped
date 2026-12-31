const {test,beforeEach}=require('node:test')
const assert=require('node:assert/strict')
const cog=require('@aws-sdk/client-cognito-identity-provider')
const db=require('@aws-sdk/lib-dynamodb')
const ses=require('@aws-sdk/client-sesv2')
process.env.DYNAMODB_TABLE='test'
process.env.COGNITO_USER_POOL_ID='pool'
process.env.SETUP_SENDER='no-reply@climbhyped.com'
let user,row,code,updates,existing,blocked,deliveryError
const claims={sub:'alice',username:'Google_123',auth_time:Math.floor(Date.now()/1000)}
const password='Example-Test-42!'
function fail(){throw Object.assign(new Error(),{name:'ConditionalCheckFailedException'})}
beforeEach(()=>{
  row={}; updates=[]; existing=true; blocked=false; deliveryError=false; code=undefined
  user={Username:'Google_123',Enabled:true,UserStatus:'EXTERNAL_PROVIDER',UserAttributes:[
    {Name:'sub',Value:'alice'}, {Name:'email',Value:'a@example.org'},
    {Name:'identities',Value:'[{"providerName":"Google"}]'},
  ]}
})
cog.CognitoIdentityProviderClient.prototype.send=async cmd=>{
  assert.equal(cmd.input.UserPoolId,'pool')
  if(cmd instanceof cog.ListUsersCommand)return {Users:existing?[user]:[]}
  assert.equal(cmd.input.Username,'Google_123')
  if(cmd instanceof cog.AdminGetUserCommand)return user
  updates.push(cmd)
  return {}
}
ses.SESv2Client.prototype.send=async cmd=>{
  assert.deepEqual(cmd.input.Destination.ToAddresses,['a@example.org'])
  if(deliveryError)throw Error('private error a@example.org')
  code=cmd.input.Content.Simple.Body.Text.Data.match(/[0-9]{8}/)[0]
}
db.DynamoDBDocumentClient.from=()=>({send:async cmd=>{
  if(cmd instanceof db.GetCommand)return {Item:{banned:blocked}}
  if(cmd instanceof db.TransactWriteCommand)return {}
  assert(cmd instanceof db.UpdateCommand)
  const v=cmd.input.ExpressionAttributeValues
  assert.deepEqual(cmd.input.Key,{pk:'PASSWORD#alice',sk:'SETUP'})
  if(v[':end']){
    if(row.sentAt>v[':cutoff'])fail()
    row={sentAt:v[':now'],expiresAt:v[':end'],attempts:0,verifier:v[':hash']}
    return {}
  }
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
