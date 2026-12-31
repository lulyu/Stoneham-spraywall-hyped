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

test('signup checks cannot link accounts, set passwords or send mail', () => {
  assert.deepEqual(pool.LambdaConfig.PreSignUp, {'Fn::GetAtt':['SignupGuard','Arn']})
  assert.deepEqual(pool.UserAttributeUpdateSettings.AttributesRequireVerificationBeforeUpdate, ['email'])
  assert.equal(Resources.SignupGuard.Properties.Handler, 'index.preSignup')
  const policy = Resources.SignupRole.Properties.Policies[0].PolicyDocument.Statement[0]
  assert.equal(policy.Action, 'dynamodb:PutItem')
  assert.deepEqual(policy.Condition['ForAllValues:StringLike']['dynamodb:LeadingKeys'], ['SIGNUP#*'])
  assert.doesNotMatch(JSON.stringify(Resources), /AdminLinkProviderForUser|AdminSetUserPassword|AdminUpdateUserAttributes|ses:SendEmail|me\/password/)
})
