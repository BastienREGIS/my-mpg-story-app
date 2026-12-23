const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, mocks, env = {}) {
  const exports = {}
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  vm.runInNewContext(code, {
    exports, process: { env }, URL,
    require: (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name]
      if (name === 'node:crypto' || name === 'zod') return require(name)
      throw new Error(`Unexpected dependency: ${name}`)
    },
  })
  return exports
}

test('admin session rejects invalid codes, tampering, expiry and secret rotation', async () => {
  const env = { ADMIN_MATCH_ENTRY_SECRET: 'test-only-secret', NODE_ENV: 'production' }
  let cookie
  let options
  const access = load('lib/admin-access.ts', {
    'server-only': {},
    'next/headers': { cookies: async () => ({
      get: () => cookie ? { value: cookie } : undefined,
      set: (_name, value, opts) => { cookie = value; options = opts },
    }) },
  }, env)
  assert.equal(await access.hasAdminAccess(), false)
  assert.equal(await access.unlockAdminAccess('wrong'), false)
  assert.equal(cookie, undefined)
  assert.equal(await access.unlockAdminAccess(env.ADMIN_MATCH_ENTRY_SECRET), true)
  assert.equal(await access.hasAdminAccess(), true)
  assert.equal(cookie.includes(env.ADMIN_MATCH_ENTRY_SECRET), false)
  assert.equal(options.httpOnly, true)
  assert.equal(options.secure, true)
  assert.equal(options.sameSite, 'strict')
  assert.equal(options.path, '/admin')
  const valid = cookie
  cookie = valid.slice(0, -1) + (valid.endsWith('0') ? '1' : '0')
  assert.equal(await access.hasAdminAccess(), false)
  const payload = `1.${'a'.repeat(32)}`
  cookie = `${payload}.${require('node:crypto').createHmac('sha256', env.ADMIN_MATCH_ENTRY_SECRET).update(`admin-match-session:${payload}`).digest('hex')}`
  assert.equal(await access.hasAdminAccess(), false)
  cookie = valid
  env.ADMIN_MATCH_ENTRY_SECRET = 'rotated-secret'
  assert.equal(await access.hasAdminAccess(), false)
  delete env.ADMIN_MATCH_ENTRY_SECRET
  assert.equal(await access.hasAdminAccess(), false)
  assert.equal(await access.unlockAdminAccess(''), false)
})

test('password-only access and recovery use the configured Supabase account', async () => {
  const adminId = 'c7708f62-fc99-4c79-8ba0-92667844f366'
  const email = 'admin@example.test'
  let authorizedId = null
  let lookupCount = 0
  let signedOut = false
  const actions = load('app/admin/match-results/access-actions.ts', {
    'next/headers': { headers: async () => new Headers({ origin: 'https://league.example.test' }) },
    'next/navigation': { redirect: (path) => { throw new Error(`redirect:${path}`) } },
    '@/lib/gazettes': {
      getGazetteAdminIds: () => [adminId, 'another-admin'],
      getGazetteAdminId: async () => authorizedId,
    },
    '@/lib/supabase/admin': { createServiceRoleClient: () => ({
      auth: { admin: { getUserById: async (id) => {
        lookupCount++
        assert.equal(id, adminId)
        return { data: { user: { email } }, error: null }
      } } },
    }) },
    '@/lib/supabase/server': { createClient: async () => ({
      auth: {
        signInWithPassword: async (credentials) => {
          assert.equal(credentials.email, email)
          if (credentials.password === 'wrong') return { error: { code: 'invalid_credentials' } }
          const id = credentials.password === 'other-account' ? 'another-admin' : adminId
          return { data: { user: { id } }, error: null }
        },
        signOut: async () => { signedOut = true },
        resetPasswordForEmail: async (recipient, options) => {
          assert.equal(recipient, email)
          assert.equal(options.redirectTo, 'https://league.example.test/admin/match-results/reset-password/confirm')
          return { error: null }
        },
        updateUser: async ({ password }) => {
          assert.equal(authorizedId, adminId)
          assert.equal(password, 'new-test-password')
          return { error: null }
        },
      },
    }) },
  })

  assert.equal(await actions.signInAdmin(''), 'Saisissez votre mot de passe.')
  assert.equal(lookupCount, 0)
  assert.equal(await actions.signInAdmin('wrong'), 'Mot de passe incorrect.')
  assert.equal(await actions.signInAdmin('test-password'), null)
  assert.ok(await actions.signInAdmin('other-account'))
  assert.equal(signedOut, true)
  assert.equal(await actions.requestAdminPasswordReset(), null)

  const formData = new FormData()
  formData.set('password', 'new-test-password')
  assert.ok(await actions.changeAdminPassword(null, formData))
  authorizedId = adminId
  await assert.rejects(actions.changeAdminPassword(null, formData), /redirect:\/admin\/match-results/)
})

test('the recovery callback accepts the configured account and rejects other sessions', async () => {
  let signedOut = false
  const { GET } = load('app/admin/match-results/reset-password/confirm/route.ts', {
    'next/server': { NextResponse: { redirect: (url) => url } },
    '@/lib/gazettes': { getGazetteAdminIds: () => ['configured-id'] },
    '@/lib/supabase/server': { createClient: async () => ({
      auth: {
        exchangeCodeForSession: async (code) => ({
          data: { user: { id: code }, session: {} },
          error: null,
        }),
        signOut: async () => { signedOut = true },
      },
    }) },
  })

  const url = new URL('https://league.example.test/admin/match-results/reset-password/confirm')
  assert.equal((await GET({ url: url.href, nextUrl: url })).search, '?erreur=1')
  url.searchParams.set('code', 'configured-id')
  assert.equal((await GET({ url: url.href, nextUrl: url })).pathname, '/admin/match-results/reset-password')
  assert.equal(signedOut, false)
  url.searchParams.set('code', 'other-id')
  assert.equal((await GET({ url: url.href, nextUrl: url })).search, '?erreur=1')
  assert.equal(signedOut, true)
})

test('privileged results and gazette actions reject unauthenticated calls before database access', async () => {
  let databaseCalls = 0
  const mocks = {
    '@/lib/gazettes': { getGazetteAdminId: async () => null },
    '@/lib/supabase/admin': { createServiceRoleClient: () => { databaseCalls++; throw new Error('Database must not be reached') } },
    '@/lib/queries': {},
    '@/lib/match-events': load('lib/match-events.ts', {}),
    '@/lib/match-entry-persistence': load('lib/match-entry-persistence.ts', {}),
    '@/lib/official-bonuses': load('lib/official-bonuses.ts', {}),
    'next/cache': {},
  }
  const actions = load('app/admin/match-results/actions.ts', mocks)
  const gazettes = load('app/admin/match-results/gazette-actions.ts', mocks)
  assert.equal((await actions.submitBulkMatchResults({}, null)).ok, false)
  assert.equal(await actions.getExistingMatchEntryAction('', 1, '', ''), null)
  assert.equal((await actions.closeSeasonAction('')).success, false)
  assert.equal((await actions.reopenSeasonAction('')).success, false)
  assert.equal((await gazettes.getGazetteWorkspaceState('', '')).authorized, false)
  assert.equal((await gazettes.createGazetteImageUploadAction('', '', '', 0)).ok, false)
  assert.equal((await gazettes.saveGazetteAction(new FormData())).ok, false)
  assert.equal((await gazettes.useAutomaticHeadlineAction('', '')).ok, false)
  assert.equal(databaseCalls, 0)
})
