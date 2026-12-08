import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: "export * from './tab-groups.ts'; export { normalizeAppState } from './ipc.ts';",
    resolveDir: fileURLToPath(new URL('../src/', import.meta.url))
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false
});
const {
  TAB_GROUP_COLORS,
  isTabGroupColor,
  pickAutoGroupColor,
  createTabGroup,
  getGroupById,
  getGroupTabs,
  addTabToGroup,
  createGroupWithTab,
  removeTabFromGroup,
  ungroupTabs,
  renameGroup,
  setGroupColor,
  toggleGroupCollapsed,
  setGroupCollapsed,
  pruneEmptyGroups,
  enforceGroupContiguity,
  moveTabWithGroups,
  moveGroupBlock,
  serializeTabGroups,
  restoreTabGroups,
  normalizeAppState
} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`);

const group = (id, color = 'blue') => ({ id, title: '', color, collapsed: false });
const tab = (id, groupId = null, closed = false, filePath = id) => ({
  id, filePath, closed, groupId
});
const openIds = (tabs) => tabs.filter(({ closed }) => !closed).map(({ id }) => id);
const samePath = (a, b) => a.replaceAll('\\', '/').toLowerCase() === b.replaceAll('\\', '/').toLowerCase();

test('exposes and validates the nine Chrome colors in display order', () => {
  assert.deepEqual(TAB_GROUP_COLORS.map(({ id, label }) => [id, label]), [
    ['grey', 'Gris'], ['blue', 'Azul'], ['red', 'Rojo'], ['yellow', 'Amarillo'],
    ['green', 'Verde'], ['pink', 'Rosa'], ['purple', 'Morado'], ['cyan', 'Cian'],
    ['orange', 'Naranja']
  ]);
  assert.ok(TAB_GROUP_COLORS.every(({ id }) => isTabGroupColor(id)));
  for (const invalid of ['auto', 'Blue', '', '__proto__', null, undefined, 0, {}]) {
    assert.equal(isTabGroupColor(invalid), false);
  }
});

test('picks the first unused color and breaks least-used ties in automatic order', () => {
  const order = ['blue', 'red', 'green', 'yellow', 'purple', 'cyan', 'pink', 'orange', 'grey'];
  const groups = [];
  for (const color of order) {
    assert.equal(pickAutoGroupColor(groups), color);
    groups.push(group(color, color));
  }
  assert.equal(pickAutoGroupColor(groups), 'blue');
  groups.push(group('other-blue'));
  assert.equal(pickAutoGroupColor(groups), 'red');
  assert.equal(setGroupColor(groups, 'red', null), 'green');
  assert.equal(setGroupColor([group('solo')], 'solo', null), 'red');
  assert.equal(setGroupColor(groups, 'missing', null), null);
});

test('creates unique groups and exposes metadata changes and missing IDs', () => {
  const groups = [];
  const first = createTabGroup(groups);
  const second = createTabGroup(groups, { title: 'Pinned', color: 'pink', collapsed: true });
  assert.deepEqual(first, group(first.id));
  assert.notEqual(first.id, second.id);
  assert.deepEqual(groups, [first, second]);
  assert.equal(getGroupById(groups, first.id), first);
  for (const missing of [null, undefined, 'missing']) {
    assert.equal(getGroupById(groups, missing), null);
  }
  assert.equal(renameGroup(groups, second.id, 'Work'), true);
  assert.equal(renameGroup(groups, 'missing', 'Work'), false);
  assert.equal(setGroupColor(groups, second.id, 'cyan'), 'cyan');
  assert.equal(toggleGroupCollapsed(groups, second.id), false);
  assert.equal(setGroupCollapsed(groups, second.id, true), true);
  assert.equal(toggleGroupCollapsed(groups, 'missing'), null);
  assert.equal(setGroupCollapsed(groups, 'missing', true), false);
  assert.deepEqual(second, { id: second.id, title: 'Work', color: 'cyan', collapsed: true });
});

test('adds and transfers open tabs, prunes empty groups and rejects invalid operations', () => {
  const groups = [group('g'), group('h')];
  const tabs = [tab('a', 'g'), tab('b'), tab('c', 'h'), tab('d', 'g', true)];
  assert.equal(addTabToGroup(tabs, groups, 'd', 'g'), false);
  assert.equal(addTabToGroup(tabs, groups, 'missing', 'g'), false);
  assert.equal(addTabToGroup(tabs, groups, 'b', 'missing'), false);
  assert.equal(addTabToGroup(tabs, groups, 'a', 'g'), false);
  assert.equal(addTabToGroup(tabs, groups, 'b', 'g'), true);
  assert.equal(addTabToGroup(tabs, groups, 'c', 'g'), true);
  assert.deepEqual(getGroupTabs(tabs, 'g').map(({ id }) => id), ['a', 'b', 'c']);
  assert.deepEqual(groups.map(({ id }) => id), ['g']);
  assert.equal(removeTabFromGroup(tabs, groups, 'b'), true);
  assert.equal(removeTabFromGroup(tabs, groups, 'b'), false);
  assert.equal(removeTabFromGroup(tabs, groups, 'd'), false);
  assert.deepEqual(openIds(tabs), ['a', 'c', 'b']);
  assert.equal(ungroupTabs(tabs, groups, 'g'), true);
  assert.equal(ungroupTabs(tabs, groups, 'g'), false);
  assert.ok(tabs.every(({ groupId }) => groupId === null));
  assert.deepEqual(groups, []);
});

test('creates a group for an open tab and removes its previous group if empty', () => {
  const groups = [group('old')];
  const tabs = [tab('a', 'old'), tab('b', null, true)];
  assert.equal(createGroupWithTab(tabs, groups, 'b'), null);
  assert.equal(createGroupWithTab(tabs, groups, 'missing'), null);
  const created = createGroupWithTab(tabs, groups, 'a', { title: 'New', color: 'orange' });
  assert.deepEqual(groups, [created]);
  assert.equal(tabs[0].groupId, created.id);
  assert.deepEqual(created, { id: created.id, title: 'New', color: 'orange', collapsed: false });
  assert.equal(removeTabFromGroup(tabs, groups, 'a'), true);
  assert.deepEqual(groups, []);
});

test('restores contiguity at first occurrence while preserving order and closed slots', () => {
  const groups = [group('g'), group('h'), group('empty')];
  const closed = tab('closed', 'empty', true);
  const tabs = [tab('a', 'g'), closed, tab('b', 'h'), tab('c'), tab('d', 'g'), tab('e', 'h')];
  enforceGroupContiguity(tabs, groups);
  assert.deepEqual(openIds(tabs), ['a', 'd', 'b', 'e', 'c']);
  assert.equal(tabs[1], closed);
  enforceGroupContiguity(tabs, groups);
  assert.deepEqual(openIds(tabs), ['a', 'd', 'b', 'e', 'c']);
  assert.equal(pruneEmptyGroups(tabs, groups), true);
  assert.deepEqual(groups.map(({ id }) => id), ['g', 'h']);
  assert.equal(pruneEmptyGroups(tabs, groups), false);
});

test('moves a tab within, between and out of groups using source-excluded open indices', () => {
  const groups = [group('g'), group('h')];
  const tabs = [tab('a', 'g'), tab('closed', null, true), tab('b', 'g'), tab('c'), tab('d', 'h')];
  assert.equal(moveTabWithGroups(tabs, groups, 'a', 1, 'g'), true);
  assert.deepEqual(openIds(tabs), ['b', 'a', 'c', 'd']);
  assert.equal(moveTabWithGroups(tabs, groups, 'a', 1, 'g'), false);
  assert.equal(moveTabWithGroups(tabs, groups, 'b', 999, 'h'), true);
  assert.deepEqual(openIds(tabs), ['a', 'c', 'd', 'b']);
  assert.equal(moveTabWithGroups(tabs, groups, 'a', -10, null), true);
  assert.deepEqual(openIds(tabs), ['a', 'c', 'd', 'b']);
  assert.deepEqual(groups.map(({ id }) => id), ['h']);
  assert.equal(moveTabWithGroups(tabs, groups, 'c', 2, null), true);
  assert.deepEqual(openIds(tabs), ['a', 'd', 'b', 'c']);
  assert.equal(moveTabWithGroups(tabs, groups, 'closed', 0, null), false);
  assert.equal(moveTabWithGroups(tabs, groups, 'a', 0, 'missing'), false);
  assert.equal(moveTabWithGroups(tabs, groups, 'a', NaN, null), false);
  assert.equal(tabs[1].id, 'closed');
});

test('moves whole blocks without splitting other groups, including collapsed groups', () => {
  const groups = [group('g'), { ...group('h'), collapsed: true }, group('empty')];
  const tabs = [tab('a', 'g'), tab('b', 'g'), tab('c'), tab('d', 'h'), tab('e', 'h')];
  assert.equal(moveGroupBlock(tabs, groups, 'g', 2), true);
  assert.deepEqual(openIds(tabs), ['c', 'd', 'e', 'a', 'b']);
  assert.equal(moveGroupBlock(tabs, groups, 'g', 3), false);
  assert.equal(moveGroupBlock(tabs, groups, 'h', -10), true);
  assert.deepEqual(openIds(tabs), ['d', 'e', 'c', 'a', 'b']);
  assert.equal(moveGroupBlock(tabs, groups, 'missing', 0), false);
  assert.equal(moveGroupBlock(tabs, groups, 'empty', 0), false);
});

test('serializes only live assignments and copies persisted groups', () => {
  const groups = [group('g'), group('empty')];
  const tabs = [
    tab('a', 'g', false, '__proto__'), tab('b', 'empty', true),
    tab('c', 'missing'), tab('d')
  ];
  const saved = serializeTabGroups(tabs, groups);
  assert.deepEqual(saved, { tabGroups: [group('g')], tabGroupMap: { ['__proto__']: 'g' } });
  assert.notEqual(saved.tabGroups[0], groups[0]);
  assert.equal(Object.getPrototypeOf(saved.tabGroupMap), Object.prototype);
});

test('restores path-equivalent assignments, prunes missing groups and advances the ID counter', () => {
  const liveId = 'group-4000';
  const savedGroups = [
    { ...group(liveId, 'red'), title: 'Docs', collapsed: true },
    group('group-4001')
  ];
  const tabs = [
    tab('a', null, false, 'C:/docs/a.txt'), tab('b', 'stale'),
    tab('c', null, false, 'C:/docs/c.txt'), tab('d', 'stale', true)
  ];
  const restored = restoreTabGroups(tabs, savedGroups, {
    'c:\\DOCS\\A.txt': liveId, 'C:/docs/c.txt': liveId, b: 'missing', d: 'group-4001'
  }, samePath);
  assert.deepEqual(restored, [savedGroups[0]]);
  assert.notEqual(restored[0], savedGroups[0]);
  assert.deepEqual(openIds(tabs), ['a', 'c', 'b']);
  assert.deepEqual(tabs.map(({ groupId }) => groupId), [liveId, liveId, null, null]);
  assert.equal(createTabGroup(restored).id, 'group-4002');
  assert.deepEqual(restoreTabGroups(tabs, undefined, undefined, samePath), []);
  assert.ok(tabs.every(({ groupId }) => groupId === null));
});

test('normalizes app state aliases, legacy data and malformed group fields', () => {
  const raw = {
    theme: 'dark', recent_files: ['old.txt', 42], lastTabs: ['open.txt'],
    tabGroups: null,
    tab_groups: [{ id: 'g', color: 'bogus', collapsed: 1 }, null, { id: 2 }],
    tab_group_map: JSON.parse('{"open.txt":"g","bad":false,"__proto__":"g"}')
  };
  assert.deepEqual(normalizeAppState(raw), {
    theme: 'dark', recentFiles: ['old.txt'], lastTabs: ['open.txt'],
    tabGroups: [group('g')], tabGroupMap: { 'open.txt': 'g', ['__proto__']: 'g' }
  });
  const preferred = { ...group('preferred', 'green'), title: 'Visible', collapsed: true };
  assert.deepEqual(normalizeAppState({
    ...raw, tabGroups: [preferred], tabGroupMap: { 'new.txt': 'preferred' }
  }), {
    theme: 'dark', recentFiles: ['old.txt'], lastTabs: ['open.txt'],
    tabGroups: [preferred], tabGroupMap: { 'new.txt': 'preferred' }
  });
  for (const value of [undefined, [], { tabGroups: {}, tabGroupMap: ['g'] }]) {
    assert.deepEqual(normalizeAppState(value), {
      theme: 'system', recentFiles: [], lastTabs: [], tabGroups: [], tabGroupMap: {}
    });
  }
});
