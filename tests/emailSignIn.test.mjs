import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { Resources } = JSON.parse(readFileSync('infra/cloudformation/backend.json'))
const pool = Resources.UserPool.Properties
const client = Resources.UserClient.Properties

test('email signup requires confirmation and recovery uses verified email', () => {
  assert.equal(pool.AdminCreateUserConfig.AllowAdminCreateUserOnly, false)
  assert.deepEqual(pool.UsernameAttributes, ['email'])
  assert.deepEqual(pool.AutoVerifiedAttributes, ['email'])
  assert.deepEqual(pool.AccountRecoverySetting.RecoveryMechanisms, [{ Name: 'verified_email', Priority: 1 }])
  assert(pool.Policies.PasswordPolicy.MinimumLength >= 12)
})

test('one public OAuth code client supports local and Google identities', () => {
  assert.deepEqual(client.UserPoolId, { Ref: 'UserPool' })
  assert.deepEqual(new Set(client.SupportedIdentityProviders), new Set(['COGNITO', 'Google']))
  assert.deepEqual(client.AllowedOAuthFlows, ['code'])
  assert(client.AllowedOAuthScopes.includes('stoneham-api/write'))
  assert.equal(client.GenerateSecret, false)
  assert.equal(client.PreventUserExistenceErrors, 'ENABLED')
})

test('password setup requires an authorized API request and uses an isolated role', () => {
  for (const route of ['PasswordCodeRoute', 'PasswordConfirmRoute']) {
    const p = Resources[route].Properties
    assert.equal(p.AuthorizationType, 'JWT')
    assert.deepEqual(p.AuthorizationScopes, ['stoneham-api/write'])
    assert.deepEqual(p.AuthorizerId, {Ref:'JwtAuthorizer'})
    assert.deepEqual(p.Target, {'Fn::Sub':'integrations/${PasswordIntegration}'})
  }
  assert.deepEqual(pool.LambdaConfig.PreSignUp, {'Fn::GetAtt':['SignupGuard','Arn']})
  assert.equal(Resources.PasswordFunction.Properties.Handler, 'index.passwordHandler')
  const actions = name => Resources[name].Properties.Policies.flatMap(p=>p.PolicyDocument.Statement).flatMap(s=>s.Action)
  assert(actions('PasswordRole').includes('cognito-idp:AdminSetUserPassword'))
  assert(!actions('Role').includes('cognito-idp:AdminSetUserPassword'))
  assert(!actions('PasswordRole').includes('cognito-idp:AdminAddUserToGroup'))
})
