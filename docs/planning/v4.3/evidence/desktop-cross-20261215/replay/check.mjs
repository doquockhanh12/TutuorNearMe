import assert from 'node:assert/strict'
import { startLiveBackend } from '../../../../../../apps/web/tests/v4/s1-live/harness.mjs'
import { startPortableAuthProfile } from '../../../../../../apps/web/tests/v4/s1-live/gotrue-profile.mjs'
import { browserFixture } from '../../../../../../apps/web/tests/v4/s0-browser-fixture.js'

let live, browser
try {
  live = await startLiveBackend(startPortableAuthProfile)
  assert.equal(new URL(live.origin).hostname, '127.0.0.1')
  assert.equal(new URL(live.profile.runtimeDatabaseUrl).hostname, '127.0.0.1')
  browser = await browserFixture()
  console.log('TNM-CROSS {"stage":"local-bootstrap","ok":true}')
} catch (error) {
  console.log('TNM-CROSS ' + JSON.stringify({ stage: 'local-bootstrap', error: error.name, code: error.cause?.code }))
  process.exitCode = 1
} finally {
  try {
    await browser?.close()
  } finally {
    await live?.stop()
  }
}
