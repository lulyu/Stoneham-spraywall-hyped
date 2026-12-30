const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright')
const assert = require('node:assert/strict')

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] })
  try {
    const page = await browser.newPage({ viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true })
    const app = process.env.APP_URL || 'http://127.0.0.1:4173'
    await page.route('https://**/*', route => route.abort())
    const requests = []
    page.on('request', req => requests.push(new URL(req.url()).pathname))
    const preview = page.locator('.wall-preview')
    const full = page.locator('.wall-image')
    const transform = () => page.locator('.wall-stage').evaluate(el => el.style.transform)
    const gate = Promise.withResolvers()
    const jpeg = '**/wall-cache/**/wall.jpg'
    await page.route(jpeg, async route => { await gate.promise; await route.continue() })
    await page.goto(app, {waitUntil:'domcontentloaded'})
    await preview.evaluate(img => img.decode())
    assert.equal(await preview.evaluate(img => img.naturalWidth), 1600)
    assert.equal(await full.evaluate(img => img.naturalWidth), 0)
    assert.equal(requests.filter(p => p.endsWith('/preview.webp')).length, 1)
    const first = await transform()
    await page.locator('.wall-viewport').hover()
    await page.mouse.wheel(0,-350)
    await page.waitForFunction(old => document.querySelector('.wall-stage').style.transform !== old, first)
    const zoom = await transform()
    const rect = await preview.boundingBox()
    gate.resolve()
    await preview.waitFor({state:'detached'})
    assert.equal(await full.evaluate(img => img.naturalWidth), 7292)
    assert.deepEqual(await full.boundingBox(), rect)
    assert.equal(await transform(), zoom)
    assert.equal(requests.filter(p => p.endsWith('/wall.jpg')).length, 1)

    await page.unroute(jpeg)
    await page.route(jpeg, route => route.abort())
    await page.reload({waitUntil:'networkidle'})
    await preview.evaluate(img => img.decode())
    assert.equal(await full.evaluate(img => img.naturalWidth), 0)

    await page.unroute(jpeg)
    await page.route('**/preview.webp', route => route.abort())
    await page.reload({waitUntil:'networkidle'})
    await full.evaluate(img => img.decode())
    await preview.waitFor({state:'detached'})

    requests.length = 0
    await page.goto(new URL('/?wallVersion=2026-10-v4',app).href, {waitUntil:'networkidle'})
    assert.match(await full.getAttribute('src'), /stoneham-spraywall-canonical.jpg$/)
    assert(!requests.some(p => p.includes('wall-cache/')))
    console.log('Verified preview, zoom stability, full image, network failures and history.')
  } finally {
    await browser.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
