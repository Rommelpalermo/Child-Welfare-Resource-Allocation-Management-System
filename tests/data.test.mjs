import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { SourceTextModule, SyntheticModule, createContext } from 'node:vm';

async function loadData(activeUsers, selectedUser) {
  const context = createContext({});
  const calls = [];
  const db = () => ({
    from: (table) => ({
      select: () => ({
        eq: (column, value) => {
          calls.push([table, column, value]);
          if (column === 'id') return { maybeSingle: async () => ({ data: selectedUser, error: null }) };
          return { order: async () => ({ data: activeUsers, error: null }) };
        },
      }),
    }),
  });
  const must = async (query) => {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return data;
  };
  const modules = { 'server-only': {}, './supabase': { db, must } };
  const source = await readFile(new URL('../lib/data.js', import.meta.url), 'utf8');
  const module = new SourceTextModule(source, { context });
  await module.link((specifier) => new SyntheticModule(Object.keys(modules[specifier]), function () {
    for (const [name, value] of Object.entries(modules[specifier])) this.setExport(name, value);
  }, { context }));
  await module.evaluate();
  return { resolveFields: module.namespace.resolveFields, calls };
}

const entity = {
  fields: [{
    name: 'received_by',
    type: 'select',
    selfDefault: true,
    ref: { table: 'users', value: 'id', label: ['full_name', 'username'], order: 'full_name', eq: ['status', 'active'] },
  }],
};

test('existing inactive receiver remains selectable when editing a donation', async () => {
  const { resolveFields, calls } = await loadData(
    [{ id: 1, full_name: 'Active User', username: 'active.user' }],
    { id: 2, full_name: 'Former User', username: 'former.user' },
  );
  const [field] = await resolveFields(entity, { role: 'admin', user: { id: 1 }, values: { received_by: 2 }, creating: false });
  assert.equal(field.value, '2');
  assert.equal(field.options.length, 2);
  assert.equal(field.options[1].value, '2');
  assert.equal(field.options[1].label, 'Former User · former.user (inactive)');
  assert.equal(calls.length, 2);
});

test('new donations only offer active receivers and default to the signed-in user', async () => {
  const { resolveFields, calls } = await loadData([{ id: 1, full_name: 'Active User', username: 'active.user' }], null);
  const [field] = await resolveFields(entity, { role: 'admin', user: { id: 1 }, creating: true });
  assert.equal(field.value, '1');
  assert.equal(field.options.length, 1);
  assert.equal(field.options[0].label, 'Active User · active.user');
  assert.equal(calls.length, 1);
});
