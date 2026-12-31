const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright')
const api = 'https://kurd8a9bz9.execute-api.us-east-1.amazonaws.com'

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] })
  try {
    const page = await browser.newPage({ viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true })
    page.setDefaultTimeout(10000)
    await page.addInitScript(() => {
      sessionStorage.setItem('oidc.user:https://cognito-idp.us-east-1.amazonaws.com/us-east-1_fvraMpcpi:537q15f8r1ppgtpucjoa5pad1r', JSON.stringify({
        access_token: 'fixture', token_type: 'Bearer', expires_at: Math.floor(Date.now()/1000)+3600,
        profile: {sub:'alice',name:'Alice',email:'alice@example.org','cognito:username':'Google_123'},
      }))
    })
    let submits = 0
    await page.route('https://**/*', async route => {
      const req = route.request()
      if (!req.url().startsWith(api+'/')) return route.abort()
      const path = new URL(req.url()).pathname
      const send = (json,status=200) => route.fulfill({status,json})
      if (path === '/v1/me') return send({userId:'alice',isAdmin:false})
      if (path === '/v1/me/profile') return send({displayName:'Alice',bio:''})
      if (path.startsWith('/v1/me/password/')) {
        assert.equal(req.headers().authorization,'Bearer fixture')
        if (path.endsWith('/code')) {
          assert.deepEqual(req.postDataJSON(),{})
          return send({challenge:'example'})
        }
        assert.equal(req.postDataJSON().challenge,'example')
        submits++
        return submits===1 ? send({error:'Invalid or expired code.'},400) : send({success:true})
      }
      return send({items:[]})
    })
    await page.goto(process.env.APP_URL || 'http://127.0.0.1:5197')
    await page.getByLabel('Account menu',{exact:true}).click()
    await page.getByText('Profile · Alice',{exact:true}).click()
    await page.getByText('Login & security',{exact:true}).click()
    await page.getByRole('button',{name:'Set password',exact:true}).click()
    await page.getByLabel('Email code').waitFor()
    await page.locator('.login-security').scrollIntoViewIfNeeded()
    if (process.env.SCREENSHOT) await page.screenshot({path:process.env.SCREENSHOT})
    await page.getByLabel('Email code').fill('01234567')
    await page.getByLabel('New password').fill('Example-Test-42!')
    await page.getByLabel('Confirm password').fill('Mismatch')
    const save = page.getByRole('button',{name:'Save password'})
    await save.click()
    await page.getByText('Passwords do not match.').waitFor()
    assert.equal(submits,0)
    await page.getByLabel('Confirm password').fill('Example-Test-42!')
    await save.click()
    await page.getByText('Invalid or expired code.').waitFor()
    await page.getByLabel('Email code').fill('87654321')
    await save.click()
    await page.getByText(/Password set\./).waitFor()
    assert.equal(await page.locator('input[type=password]').count(),0)
    assert.equal(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('Example-Test-42!')),false)
    console.log('PASS: Google profile, email challenge, mismatch, retry, success and storage checks')
  } finally { await browser.close() }
}
main().catch(error=>{console.error(error);process.exitCode=1})
