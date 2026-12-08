import type { TabGroup, TabGroupColor } from './types.js';

export interface GroupableTab {
  id: string;
  filePath: string;
  closed: boolean;
  groupId?: string | null;
}

export interface TabGroupColorSpec {
  id: TabGroupColor;
  label: string;
}

export const TAB_GROUP_COLORS: readonly TabGroupColorSpec[] = [
  { id: 'grey', label: 'Gris' },
  { id: 'blue', label: 'Azul' },
  { id: 'red', label: 'Rojo' },
  { id: 'yellow', label: 'Amarillo' },
  { id: 'green', label: 'Verde' },
  { id: 'pink', label: 'Rosa' },
  { id: 'purple', label: 'Morado' },
  { id: 'cyan', label: 'Cian' },
  { id: 'orange', label: 'Naranja' }
];

const AUTO_COLOR_ORDER: readonly TabGroupColor[] = [
  'blue', 'red', 'green', 'yellow', 'purple', 'cyan', 'pink', 'orange', 'grey'
];
let nextGroupNumber = 1n;

export function isTabGroupColor(value: unknown): value is TabGroupColor {
  return TAB_GROUP_COLORS.some(({ id }) => id === value);
}

function leastUsedColor(groups: readonly TabGroup[], excluded?: TabGroupColor): TabGroupColor {
  const counts = new Map<TabGroupColor, number>();
  for (const { color } of groups) {
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  let best: TabGroupColor = 'blue';
  let bestCount = Infinity;
  for (const color of AUTO_COLOR_ORDER) {
    if (color === excluded) continue;
    const count = counts.get(color) ?? 0;
    if (count === 0) return color;
    if (count < bestCount) {
      best = color;
      bestCount = count;
    }
  }
  return best;
}

export function pickAutoGroupColor(groups: readonly TabGroup[]): TabGroupColor {
  return leastUsedColor(groups);
}

export function createTabGroup(
  groups: TabGroup[],
  options?: { title?: string; color?: TabGroupColor | null; collapsed?: boolean }
): TabGroup {
  let id: string;
  do {
    id = `group-${nextGroupNumber++}`;
  } while (getGroupById(groups, id));

  const group: TabGroup = {
    id,
    title: options?.title ?? '',
    color: options?.color ?? pickAutoGroupColor(groups),
    collapsed: options?.collapsed ?? false
  };
  groups.push(group);
  return group;
}

export function getGroupById(
  groups: readonly TabGroup[],
  groupId: string | null | undefined
): TabGroup | null {
  return groups.find(({ id }) => id === groupId) ?? null;
}

export function getGroupTabs<T extends GroupableTab>(tabs: readonly T[], groupId: string): T[] {
  return tabs.filter((tab) => !tab.closed && tab.groupId === groupId);
}

export function addTabToGroup<T extends GroupableTab>(
  tabs: T[],
  groups: TabGroup[],
  tabId: string,
  groupId: string
): boolean {
  const tab = tabs.find((item) => !item.closed && item.id === tabId);
  if (!tab || tab.groupId === groupId || !getGroupById(groups, groupId)) return false;
  const lastMember = getGroupTabs(tabs, groupId).pop();
  const others = tabs.filter((item) => !item.closed && item !== tab);
  const index = lastMember
    ? others.indexOf(lastMember) + 1
    : tabs.filter((item) => !item.closed).indexOf(tab);
  return moveTabWithGroups(tabs, groups, tabId, index, groupId);
}

export function createGroupWithTab<T extends GroupableTab>(
  tabs: T[],
  groups: TabGroup[],
  tabId: string,
  options?: { title?: string; color?: TabGroupColor | null }
): TabGroup | null {
  const tab = tabs.find((item) => !item.closed && item.id === tabId);
  if (!tab) return null;
  const group = createTabGroup(groups, options);
  addTabToGroup(tabs, groups, tabId, group.id);
  return group;
}

export function removeTabFromGroup<T extends GroupableTab>(
  tabs: T[],
  groups: TabGroup[],
  tabId: string
): boolean {
  const tab = tabs.find((item) => !item.closed && item.id === tabId);
  if (!tab || tab.groupId == null) return false;
  tab.groupId = null;
  enforceGroupContiguity(tabs, groups);
  pruneEmptyGroups(tabs, groups);
  return true;
}

export function ungroupTabs<T extends GroupableTab>(
  tabs: T[],
  groups: TabGroup[],
  groupId: string
): boolean {
  const index = groups.findIndex(({ id }) => id === groupId);
  if (index === -1) return false;
  for (const tab of tabs) {
    if (tab.groupId === groupId) tab.groupId = null;
  }
  groups.splice(index, 1);
  return true;
}

export function renameGroup(groups: TabGroup[], groupId: string, title: string): boolean {
  const group = getGroupById(groups, groupId);
  if (!group || group.title === title) return false;
  group.title = title;
  return true;
}

export function setGroupColor(
  groups: TabGroup[],
  groupId: string,
  color: TabGroupColor | null
): TabGroupColor | null {
  const group = getGroupById(groups, groupId);
  if (!group) return null;
  group.color = color ?? leastUsedColor(groups, group.color);
  return group.color;
}

export function toggleGroupCollapsed(groups: TabGroup[], groupId: string): boolean | null {
  const group = getGroupById(groups, groupId);
  if (!group) return null;
  group.collapsed = !group.collapsed;
  return group.collapsed;
}

export function setGroupCollapsed(
  groups: TabGroup[],
  groupId: string,
  collapsed: boolean
): boolean {
  const group = getGroupById(groups, groupId);
  if (!group || group.collapsed === collapsed) return false;
  group.collapsed = collapsed;
  return true;
}

export function pruneEmptyGroups<T extends GroupableTab>(
  tabs: readonly T[],
  groups: TabGroup[]
): boolean {
  const usedIds = new Set(tabs.filter((tab) => !tab.closed).map((tab) => tab.groupId));
  const remaining = groups.filter(({ id }) => usedIds.has(id));
  if (remaining.length === groups.length) return false;
  groups.splice(0, groups.length, ...remaining);
  return true;
}

function replaceOpenOrder<T extends GroupableTab>(tabs: T[], openTabs: readonly T[]): void {
  let index = 0;
  for (let slot = 0; slot < tabs.length; slot += 1) {
    if (!tabs[slot].closed) tabs[slot] = openTabs[index++];
  }
}

export function enforceGroupContiguity<T extends GroupableTab>(
  tabs: T[],
  groups: readonly TabGroup[]
): void {
  const blocks = new Map<string, T[]>(groups.map(({ id }) => [id, []]));
  const openTabs = tabs.filter((tab) => !tab.closed);
  for (const tab of openTabs) {
    if (tab.groupId != null) blocks.get(tab.groupId)?.push(tab);
  }

  const emitted = new Set<string>();
  const reordered = openTabs.flatMap((tab) => {
    const id = tab.groupId;
    if (id == null) return [tab];
    const block = blocks.get(id);
    if (!block) return [tab];
    if (emitted.has(id)) return [];
    emitted.add(id);
    return block;
  });
  replaceOpenOrder(tabs, reordered);
}

function insertionIndex(
  tabs: readonly GroupableTab[],
  groups: readonly TabGroup[],
  requested: number,
  groupId: string | null
): number {
  const index = Math.max(0, Math.min(Math.trunc(requested), tabs.length));
  const first = tabs.findIndex((tab) => groupId !== null && tab.groupId === groupId);
  if (first !== -1) {
    let end = first + 1;
    while (tabs[end]?.groupId === groupId) end += 1;
    return Math.max(first, Math.min(index, end));
  }

  const leftGroupId = tabs[index - 1]?.groupId;
  if (leftGroupId == null || tabs[index]?.groupId !== leftGroupId || !getGroupById(groups, leftGroupId)) {
    return index;
  }
  let start = index - 1;
  while (tabs[start - 1]?.groupId === leftGroupId) start -= 1;
  let end = index + 1;
  while (tabs[end]?.groupId === leftGroupId) end += 1;
  return index - start < end - index ? start : end;
}

// Los índices cuentan las pestañas abiertas que quedan tras retirar el origen del arrastre.
export function moveTabWithGroups<T extends GroupableTab>(
  tabs: T[],
  groups: TabGroup[],
  tabId: string,
  targetOpenIndex: number,
  targetGroupId: string | null
): boolean {
  if (!Number.isFinite(targetOpenIndex)
      || (targetGroupId !== null && !getGroupById(groups, targetGroupId))) return false;

  const openTabs = tabs.filter((tab) => !tab.closed);
  const sourceIndex = openTabs.findIndex(({ id }) => id === tabId);
  if (sourceIndex === -1) return false;
  const [tab] = openTabs.splice(sourceIndex, 1);
  const index = insertionIndex(openTabs, groups, targetOpenIndex, targetGroupId);
  if (sourceIndex === index && (tab.groupId ?? null) === targetGroupId) return false;

  tab.groupId = targetGroupId;
  openTabs.splice(index, 0, tab);
  replaceOpenOrder(tabs, openTabs);
  pruneEmptyGroups(tabs, groups);
  return true;
}

export function moveGroupBlock<T extends GroupableTab>(
  tabs: T[],
  groups: readonly TabGroup[],
  groupId: string,
  targetOpenIndex: number
): boolean {
  if (!Number.isFinite(targetOpenIndex) || !getGroupById(groups, groupId)) return false;
  const block = getGroupTabs(tabs, groupId);
  if (block.length === 0) return false;

  const openTabs = tabs.filter((tab) => !tab.closed);
  const reordered = openTabs.filter((tab) => tab.groupId !== groupId);
  const index = insertionIndex(reordered, groups, targetOpenIndex, null);
  reordered.splice(index, 0, ...block);
  if (openTabs.every((tab, position) => tab === reordered[position])) return false;
  replaceOpenOrder(tabs, reordered);
  return true;
}

export function serializeTabGroups<T extends GroupableTab>(
  tabs: readonly T[],
  groups: readonly TabGroup[]
): { tabGroups: TabGroup[]; tabGroupMap: Record<string, string> } {
  const validIds = new Set(groups.map(({ id }) => id));
  const entries: [string, string][] = [];
  for (const { closed, groupId, filePath } of tabs) {
    if (!closed && groupId != null && validIds.has(groupId)) entries.push([filePath, groupId]);
  }
  const usedIds = new Set(entries.map(([, id]) => id));
  return {
    tabGroups: groups.filter(({ id }) => usedIds.has(id)).map((group) => ({ ...group })),
    tabGroupMap: Object.fromEntries(entries)
  };
}

export function restoreTabGroups<T extends GroupableTab>(
  tabs: T[],
  savedGroups: readonly TabGroup[] | undefined,
  savedMap: Record<string, string> | undefined,
  samePathFn: (a: string, b: string) => boolean
): TabGroup[] {
  const groups = (savedGroups ?? []).map((group) => ({ ...group }));
  const groupIds = new Set(groups.map(({ id }) => id));
  for (const id of groupIds) {
    const match = /^group-(\d+)$/.exec(id);
    if (match) {
      const restoredNumber = BigInt(match[1]);
      if (restoredNumber >= nextGroupNumber) nextGroupNumber = restoredNumber + 1n;
    }
  }

  const entries = Object.entries(savedMap ?? {}).filter(([, id]) => groupIds.has(id));
  for (const tab of tabs) {
    const entry = tab.closed ? undefined : entries.find(([path]) => samePathFn(tab.filePath, path));
    tab.groupId = entry?.[1] ?? null;
  }
  enforceGroupContiguity(tabs, groups);
  pruneEmptyGroups(tabs, groups);
  return groups;
}
