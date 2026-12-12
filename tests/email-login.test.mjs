import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';

async function loadActions({ account = null, lookupError = null, saveError = null } = {}) {
  const calls = [];
  const context = createContext({ FormData, console });
  const emailModule = new SourceTextModule(await readFile(new URL('../lib/email.js', import.meta.url), 'utf8'), { context });
  await emailModule.link(() => {});
  await emailModule.evaluate();
  const entity = {
    table: 'users', singular: 'Account', title: 'Account Management',
    fields: [
      { name: 'full_name', label: 'Full Name', required: true },
      { name: 'email', label: 'Email Address', required: true },
      { name: 'role', label: 'Role' },
      { name: 'status', label: 'Status' },
    ],
  };
  const modules = {
    'next/navigation': { redirect: (url) => { throw new Error(`redirect:${url}`); } },
    'node:crypto': { randomUUID },
    bcryptjs: { default: { compare: async (password, hash) => password === hash, hash: async (password) => `hash:${password}` } },
    '@/lib/supabase': { db: () => ({
      from: (table) => ({
        select: () => ({
          eq: (column, value) => {
            calls.push(['lookup', table, column, value]);
            return { maybeSingle: async () => ({ data: account, error: lookupError }) };
          },
        }),
        insert: (data) => {
          calls.push(['insert', table, data]);
          return { select: () => ({ single: async () => ({ data: { id: 8 }, error: saveError }) }) };
        },
      }),
    }) },
    '@/lib/session': {
      createSession: async (user) => calls.push(['session', user.id]),
      destroySession: async () => {},
      getSession: async () => ({ id: 1, role: 'admin' }),
      requireRole: async () => ({ id: 1, role: 'admin' }),
      logActivity: async (user, action) => calls.push(['log', user?.id, action]),
    },
    '@/lib/entities': { getEntity: () => entity },
    '@/lib/email': { normalizeEmail: emailModule.namespace.normalizeEmail, isValidEmail: emailModule.namespace.isValidEmail },
  };
  const source = await readFile(new URL('../app/actions.js', import.meta.url), 'utf8');
  const module = new SourceTextModule(source, { context });
  await module.link((specifier) => {
    const values = modules[specifier];
    if (!values) throw new Error(`Unexpected import: ${specifier}`);
    return new SyntheticModule(Object.keys(values), function () {
      for (const [name, value] of Object.entries(values)) this.setExport(name, value);
    }, { context });
  });
  await module.evaluate();
  return { actions: module.namespace, calls };
}

function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

test('login normalizes email and uses it instead of the legacy username', async () => {
  const { actions, calls } = await loadActions({ account: { id: 8, role: 'admin', status: 'active', password: 'secret' } });
  await assert.rejects(actions.login(null, form({ email: '  Nicole@Example.com ', password: 'secret' })), /redirect:\/admin\/dashboard/);
  assert.deepEqual(calls[0], ['lookup', 'users', 'email', 'nicole@example.com']);
  assert.equal(calls[1][0], 'session');
});

test('login rejects usernames, wrong passwords, and inactive accounts', async () => {
  const { actions, calls } = await loadActions({ account: { id: 8, status: 'inactive', password: 'secret' } });
  assert.match((await actions.login(null, form({ email: 'admin', password: 'secret' }))).error, /valid email/);
  assert.equal(calls.length, 0);
  assert.match((await actions.login(null, form({ email: 'user@example.com', password: 'secret' }))).error, /Invalid credentials/);
  const active = await loadActions({ account: { id: 8, status: 'active', password: 'secret' } });
  assert.match((await active.actions.login(null, form({ email: 'user@example.com', password: 'wrong' }))).error, /Invalid credentials/);
});

test('login surfaces database failures', async () => {
  const { actions } = await loadActions({ lookupError: { message: 'unavailable' } });
  await assert.rejects(actions.login(null, form({ email: 'user@example.com', password: 'secret' })), /Failed to look up login account/);
});

test('new accounts use normalized email and an internal unique username', async () => {
  const { actions, calls } = await loadActions();
  const data = form({ full_name: 'Nicole', email: ' Nicole@Example.com ', role: 'admin', status: 'active', password: 'secret', confirm: 'secret' });
  await assert.rejects(actions.saveEntity('accounts', null, null, data), /redirect:\/admin\/accounts/);
  const inserted = calls.find((call) => call[0] === 'insert')[2];
  assert.equal(inserted.email, 'nicole@example.com');
  assert.match(inserted.username, /^user-[a-f0-9-]{36}$/);
  assert.equal(inserted.password, 'hash:secret');
});

test('account creation requires a valid email and surfaces duplicate email errors', async () => {
  const { actions, calls } = await loadActions();
  const invalid = form({ full_name: 'Nicole', email: 'admin', role: 'admin', status: 'active', password: 'secret', confirm: 'secret' });
  const result = await actions.saveEntity('accounts', null, null, invalid);
  assert.match(result.errors.join(' '), /valid email/);
  assert.equal(calls.length, 0);

  const duplicate = await loadActions({ saveError: { message: 'duplicate key violates unique constraint users_email_unique' } });
  const data = form({ full_name: 'Nicole', email: 'n@example.com', role: 'admin', status: 'active', password: 'secret', confirm: 'secret' });
  assert.match((await duplicate.actions.saveEntity('accounts', null, null, data)).errors[0], /already exists/);
});
