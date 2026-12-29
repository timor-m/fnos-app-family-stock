import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && context.parentURL && !/\.(ts|js|json)$/.test(specifier)) {
      const url = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(url))) return next(url.href, context);
    }
    return next(specifier, context);
  },
});
import { suggestFactor } from '../../shared/replenishment.ts';

test('unit suggestions refuse ambiguous packages and incompatible measurements', () => {
  const factor = (specification: string, unit: string, target: string) =>
    suggestFactor({ specification, unit }, target);
  assert.equal(factor('5kg/袋', '袋', '公斤'), 5);
  assert.equal(factor('500g/包', '包', 'kg'), 0.5);
  assert.equal(factor('1.8L/瓶', '瓶', '升'), 1.8);
  assert.equal(factor('12包/箱', '箱', '包'), 12);
  assert.equal(factor('', '克', 'kg'), 0.001);
  assert.equal(factor('', '升', 'kg'), undefined);
  assert.equal(factor('500g×3', '包', 'kg'), undefined);
  assert.equal(factor('5kg/袋', '箱', 'kg'), undefined);
});

test('family replenishment uses current stock, isolates units and retains per-product alerts', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'stock-replenishment-'));
  process.env.STORAGE_DIR = dir;
  process.env.NODE_ENV = 'test';
  const { getDatabase, closeDatabaseForRestore } = await import('../database/client.ts');
  const stock = await import('./inventory.service.ts');
  const { getDashboard } = await import('./dashboard.service.ts');
  const { buildPushDigest } = await import('./push-notification.service.ts');
  const {
    changeReplenishment: save,
    listReplenishment: list,
    lowGroups,
  } = await import('./replenishment.service.ts');
  const familyId = 'default-family',
    user = { id: 'local-owner', displayName: '测试', isGatewayAuthenticated: false, isGatewayAdmin: false };
  const db = getDatabase();
  t.after(() => {
    closeDatabaseForRestore();
    rmSync(dir, { recursive: true, force: true });
  });
  const add = (name: string, weight: number, quantity: number, extra = {}) =>
    stock.createManualStockIn(
      stock.parseManualStockInInput({
        familyId,
        locationId: 'default-location',
        categoryId: 'category-food',
        unit: '袋',
        name,
        specification: weight + 'kg/袋',
        quantity,
        ...extra,
      }),
      user,
    );
  const a = add('五常大米', 5, 1, { lowStockThreshold: 1 }),
    b = add('东北大米', 10, 1),
    c = add('香米', 2.5, 2);
  const members = list(user, familyId).products.map((p) => ({ ...p, factor: suggestFactor(p, 'kg') }));
  const input = { familyId, name: '大米', unit: 'kg', threshold: 5, members };
  const group = save(user, input).groups[0];
  assert.equal(group.quantity, 20);
  assert.equal(lowGroups(familyId).length, 0);
  assert.equal(getDashboard(user, familyId).summary.lowStockCount, 1);
  const outsider = { ...user, id: 'other' };
  assert.throws(() => list(outsider, familyId), /家庭不存在/);
  assert.throws(() => save(outsider, input), /家庭不存在/);
  assert.throws(() => save(user, { ...input, name: '重复', members: [members[0], members[0]] }), /重复/);
  assert.throws(() => save(user, { ...input, name: '非法', members: [{ ...members[0], factor: 0 }] }), /换算/);
  assert.throws(
    () => save(user, { ...input, name: '跨家庭', members: [{ ...members[0], productId: 'foreign' }] }),
    /重新选择/,
  );
  assert.throws(() => save(user, input), /同名/);
  const op = (id: string, body: Record<string, unknown>) =>
    stock.applyStockOperation(id, stock.parseStockOperationInput(body), user);
  op(b.batchId, { operationType: 'consume', quantity: 1 });
  op(c.batchId, { operationType: 'adjust', targetQuantity: 0, reason: '盘点' });
  assert.equal(lowGroups(familyId)[0].quantity, 5);
  assert.equal(getDashboard(user, familyId).summary.lowStockCount, 2);
  assert.equal(buildPushDigest(14, true, [familyId]).lowStock.find((r) => r.name.includes('分组'))?.quantity, 5);
  assert.equal(buildPushDigest(14, false, [familyId]).lowStock.length, 0);
  assert.equal(buildPushDigest(14, true, ['other']).lowStock.length, 0);
  op(a.batchId, { operationType: 'consume', quantity: 1 });
  assert.equal(lowGroups(familyId)[0].quantity, 0);
  add('五常大米', 5, 2, { productId: a.productId });
  assert.equal(lowGroups(familyId).length, 0);
  add('五常大米', 5, 3, { productId: a.productId, unit: '箱' });
  assert.equal(list(user, familyId).groups[0].quantity, 10);
  const saved = save(user, { ...group, familyId, threshold: 10 }).groups[0];
  assert.equal(saved.low, true);
  assert.throws(() => save(user, { ...group, familyId }, true), /已变更/);
  db.prepare("UPDATE products SET specification='新规格' WHERE id=?").run(a.productId);
  assert.equal(list(user, familyId).groups[0].incomplete, true);
  assert.equal(lowGroups(familyId).length, 0);
  assert.equal(save(user, { ...saved, familyId }, true).groups.length, 0);
  assert.equal(list(user, familyId).products.length, 4);

  await t.test('saving a new group and stock is atomic, even for a photo draft', async () => {
    const selection = {
      name: '米粮',
      unit: 'kg',
      threshold: 5,
      factor: 3,
      sourceUnit: '袋',
      specification: '3kg/袋',
    };
    const first = add('新大米', 3, 1, { replenishment: selection });
    const current = list(user, familyId).groups[0];
    assert.equal(current.quantity, 3);
    assert.equal(current.members[0].productId, first.productId);
    const existing = { ...selection, id: current.id, version: current.version };
    const { createIntakeDraft, completeIntake, getIntakeDetail } = await import('./intake.service.ts');
    const draft = createIntakeDraft(user, { familyId, locationId: 'default-location' });
    const values = {
      categoryId: 'category-food',
      name: '拍照录入',
      unit: '袋',
      quantity: 2,
      specification: '3kg/袋',
    };
    assert.throws(
      () => completeIntake(user, draft.id, { values: { ...values, replenishment: { ...existing, version: 0 } } }),
      /已变更/,
    );
    assert.notEqual(getIntakeDetail(user, draft.id).status, 'completed');
    assert.equal(list(user, familyId).products.length, 5);
    completeIntake(user, draft.id, { values: { ...values, replenishment: existing } });
    const updated = list(user, familyId).groups[0];
    assert.equal(updated.quantity, 9);
    assert.equal(updated.members.length, 2);
    assert.throws(() => add('旧版本', 3, 1, { replenishment: existing }), /已变更/);
    assert.throws(() => add('错误单位', 3, 1, { unit: '箱', replenishment: selection }), /单位/);
    assert.throws(() => add('同名冲突', 3, 1, { replenishment: selection }), /同名/);
    assert.equal(list(user, familyId).products.length, 6);
    const empty = save(user, { familyId, ...updated, members: [] }).groups[0];
    assert.equal(empty.low, false);
    assert.equal(lowGroups(familyId).length, 0);
    assert.equal(list(user, familyId).products.length, 6);
    assert.equal(save(user, { familyId, ...empty, members: updated.members }).groups[0].quantity, 9);
  });
});
