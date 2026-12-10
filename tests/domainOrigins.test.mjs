import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const t=JSON.parse(readFileSync('infra/cloudformation/backend.json'))
const old='https://stoneham-spraywall-project.vercel.app',custom='https://climbhyped.com'
function evaluate(value,additional){
 if(Array.isArray(value))return value.map(v=>evaluate(v,additional))
 if(!value||typeof value!=='object')return value
 if(value.Ref)return value.Ref==='AllowedOrigin'?old:additional
 if(value['Fn::Sub'])return value['Fn::Sub'].replace('${AllowedOrigin}',old).replace('${AdditionalOrigin}',additional)
 if(value['Fn::If'])return evaluate(value['Fn::If'][additional?1:2],additional)
 return value
}
test('additional origin is optional, HTTPS only, with a matching condition',()=>{
 const p=t.Parameters.AdditionalOrigin;assert.equal(p.Default,'')
 const pattern=new RegExp(p.AllowedPattern);assert(pattern.test(''));assert(pattern.test(custom));assert(!pattern.test('*'));assert(!pattern.test('http://climbhyped.com'));assert(!pattern.test('https://climbhyped.com/path'))
 assert.deepEqual(t.Conditions.HasAdditionalOrigin,{'Fn::Not':[{'Fn::Equals':[{'Ref':'AdditionalOrigin'},'']}]})
})
test('new custom origin preserves old API access, login callbacks and logout URLs',()=>{
 const api=t.Resources.Api.Properties,auth=Object.values(t.Resources).find(r=>r.Type==='AWS::Cognito::UserPoolClient').Properties
 assert.deepEqual(evaluate(api.CorsConfiguration.AllowOrigins,custom),[old,custom])
 assert.deepEqual(evaluate(api.CorsConfiguration.AllowOrigins,''),[old])
 for(const field of ['CallbackURLs','LogoutURLs']){
  assert.deepEqual(evaluate(auth[field],custom),[old+'/',custom+'/'])
  assert.deepEqual(evaluate(auth[field],''),[old+'/'])
 }
 assert.deepEqual(auth.AllowedOAuthFlows,['code']);assert(!auth.GenerateSecret)
})
