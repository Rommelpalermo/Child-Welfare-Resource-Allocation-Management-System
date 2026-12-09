import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';

async function loadSession({ token = 'token', payload = { id: 7 }, account = null, accountError = null, logError = null, invalidToken = false } = {}) {
  const calls = [];
  const context = createContext({ process: { env: { SESSION_SECRET: 'test-secret-at-least-16-characters' } }, TextEncoder, console });
  const exports = {
    'server-only': {},
    'next/headers': {
      cookies: async () => ({ get: () => token ? { value: token } : undefined }),
      headers: async () => ({ get: () => '127.0.0.1' }),
    },
    'next/navigation': { redirect: () => {} },
    jose: {
      SignJWT: class {},
      jwtVerify: async () => {
        if (invalidToken) throw new Error('Invalid token');
        return { payload };
      },
    },
    './supabase': {
      db: () => ({
        from: (table) => {
          calls.push(table);
          return {
            select: () => ({
              eq: (column, value) => {
                calls.push([column, value]);
                return { maybeSingle: async () => ({ data: account, error: accountError }) };
              },
            }),
            insert: async (record) => {
              calls.push(record);
              return { error: logError };
            },
          };
        },
      }),
    },
  };
  const source = await readFile(new URL('../lib/session.js', import.meta.url), 'utf8');
  const module = new SourceTextModule(source, { context });
  await module.link((specifier) => {
    const values = exports[specifier];
    if (!values) throw new Error(`Unexpected import: ${specifier}`);
    return new SyntheticModule(Object.keys(values), function () {
      for (const [name, value] of Object.entries(values)) this.setExport(name, value);
    }, { context });
  });
  await module.evaluate();
  return { session: module.namespace, calls };
}

test('session uses the current individual account and role', async () => {
  const account = { id: 7, username: 'jane.doe', full_name: 'Jane Doe', role: 'staff', status: 'active' };
  const { session, calls } = await loadSession({ account, payload: { id: 7, role: 'admin' } });
  assert.equal(await session.getSession(), account);
  assert.deepEqual(calls, ['users', ['id', 7]]);
});

test('inactive or deleted accounts cannot use existing sessions', async () => {
  for (const account of [null, { id: 7, role: 'staff', status: 'inactive' }]) {
    const { session } = await loadSession({ account });
    assert.equal(await session.getSession(), null);
  }
});

test('invalid tokens do not access the database', async () => {
  const { session, calls } = await loadSession({ invalidToken: true });
  assert.equal(await session.getSession(), null);
  assert.equal(calls.length, 0);
});

test('account lookup failures are surfaced', async () => {
  const { session } = await loadSession({ accountError: { message: 'database unavailable' } });
  await assert.rejects(session.getSession(), /Failed to verify session account/);
});

test('activity records identify the signed-in user and propagate failures', async () => {
  const { session, calls } = await loadSession();
  await session.logActivity({ id: 7 }, 'Added Donation: Example (ID 12)', 'Donation Management');
  assert.equal(calls[0], 'activity_logs');
  assert.equal(calls[1].user_id, 7);
  assert.equal(calls[1].action, 'Added Donation: Example (ID 12)');

  const failing = await loadSession({ logError: { message: 'database unavailable' } });
  await assert.rejects(failing.session.logActivity({ id: 7 }, 'Added Donation', 'Donation Management'), /activity log could not be saved/);
});
