const { test, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const cog = require('@aws-sdk/client-cognito-identity-provider')
const db = require('@aws-sdk/lib-dynamodb')
process.env.DYNAMODB_TABLE = 'test'
let pages, reservations, failDirectory, failStorage
beforeEach(() => {
  pages = [[]]
  reservations = new Map()
  failDirectory = failStorage = false
})
cog.CognitoIdentityProviderClient.prototype.send = async cmd => {
  assert(cmd instanceof cog.ListUsersCommand)
  assert.equal(cmd.input.UserPoolId, 'pool')
  assert.equal(cmd.input.Filter, undefined)
  if (failDirectory) throw Error('private detail')
  const index = Number(cmd.input.PaginationToken ?? 0)
  return { Users: pages[index], PaginationToken: index + 1 < pages.length ? String(index + 1) : undefined }
}
db.DynamoDBDocumentClient.from = () => ({ send: async cmd => {
  assert(cmd instanceof db.PutCommand)
  if (failStorage) throw Error('private detail')
  const { Item, ConditionExpression, ExpressionAttributeValues } = cmd.input
  assert.equal(ConditionExpression, 'attribute_not_exists(pk) OR expiresAt <= :now')
  assert.match(Item.pk, /^SIGNUP#[a-f0-9]{64}$/)
  if (reservations.get(Item.pk) > ExpressionAttributeValues[':now']) {
    throw Object.assign(Error(), { name: 'ConditionalCheckFailedException' })
  }
  reservations.set(Item.pk, Item.expiresAt)
} })
const { preSignup } = require('../dist/test-handler.cjs')
const native = 'PreSignUp_SignUp', google = 'PreSignUp_ExternalProvider'
const event = (triggerSource, email) => ({
  triggerSource, userPoolId: 'pool', request: { userAttributes: { email } }, response: {},
})
for (const source of [native, google]) {
  test(source + ' rejects mixed-case duplicates on later pages regardless of provider or confirmation', async () => {
    for (const UserStatus of ['EXTERNAL_PROVIDER', 'CONFIRMED', 'UNCONFIRMED']) {
      pages = [[{Attributes:[]}], [], [{UserStatus, Attributes:[{Name:'email',Value:'AlIcE@Example.org'}]}]]
      await assert.rejects(preSignup(event(source,' alice@EXAMPLE.org ')), /original method/)
    }
    assert.equal(reservations.size, 0)
  })
  test(source + ' allows distinct addresses without linking or confirming', async () => {
    for (const email of ['alice@example.org','alice+tag@example.org','a.lice@example.org']) {
      const input = event(source, email)
      assert.deepEqual(await preSignup(input), event(source, email))
    }
    assert.equal(reservations.size,3)
  })
}
test('concurrent signup across methods shares a reservation until expiry', async t => {
  t.mock.method(Date, 'now', () => 1000000)
  const a = event(native, 'ALICE@example.org'), b = event(google, 'alice@example.org')
  const results = await Promise.allSettled([preSignup(a), preSignup(b)])
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.match(results.find(r => r.status === 'rejected').reason.message, /in progress/)
  Date.now.mock.mockImplementation(() => 1120000)
  assert.equal(await preSignup(b), b)
})
test('missing email and dependency failures fail closed, administrative creation stays separate', async () => {
  await assert.rejects(preSignup(event(google, '  ')), /required/)
  failDirectory = true
  await assert.rejects(preSignup(event(native, 'test@example.org')), /^Error: Unable to check registration\. Please try again later\.$/)
  failDirectory = false
  failStorage = true
  await assert.rejects(preSignup(event(google, 'test@example.org')), /Unable to check/)
  const admin = event('PreSignUp_AdminCreateUser')
  assert.equal(await preSignup(admin),admin)
})
