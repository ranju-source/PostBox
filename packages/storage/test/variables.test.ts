import { isSecretRef, type Variable, type VariableOwner } from '@postbox/core';
import { describe, expect, it } from 'vitest';
import { countSecrets, filesOnDisk, stores } from './helpers.ts';

const global: VariableOwner = { scope: 'global' };
const variable = (key: string, more: Partial<Variable> = {}): Variable => ({
  id: key,
  key,
  enabled: true,
  isSecret: false,
  initial: null,
  current: null,
  ...more,
});

describe('variables', () => {
  it('keeps order, repeated names, and the difference between empty and not set', async () => {
    const { variables } = await stores();
    const rows = [
      variable('b', { initial: '1', current: '' }),
      variable('a', { enabled: false }),
      variable('a2', { key: 'b', current: '2' }),
    ];
    variables.save(global, rows);
    expect(variables.list(global)).toEqual(rows);
    variables.save(global, rows.toReversed().slice(1));
    expect(variables.list(global)).toEqual([rows[1], rows[0]]);
  });

  it('keeps the variables of each place apart', async () => {
    const { variables, collections, environments } = await stores();
    const owners: VariableOwner[] = [
      global,
      { scope: 'collection', id: collections.create('A') },
      { scope: 'collection', id: collections.create('B') },
      { scope: 'environment', id: environments.create('Staging') },
    ];
    owners.forEach((owner, i) => variables.save(owner, [variable(`v${i}`, { initial: String(i) })]));
    owners.forEach((owner, i) => expect(variables.list(owner)).toMatchObject([{ initial: String(i) }]));
    collections.remove((owners[1] as { id: string }).id);
    expect(variables.list(owners[1]!)).toEqual([]);
    expect(variables.list(owners[2]!)).toHaveLength(1);
  });

  it('encrypts secret values and gives them back only as references', async () => {
    const { db, variables } = await stores();
    variables.save(global, [
      variable('token', { isSecret: true, initial: 'initialsecret99', current: 'currentsecret99' }),
    ]);
    expect(filesOnDisk()).not.toMatch(/initialsecret99|currentsecret99/);
    const [saved] = variables.list(global);
    expect(isSecretRef(saved!.initial) && isSecretRef(saved!.current)).toBe(true);
    expect(variables.source(global, 'Globals').variables).toMatchObject([
      { initial: 'initialsecret99', current: 'currentsecret99', isSecret: true },
    ]);

    variables.save(global, [{ ...saved!, key: 'renamed', current: null }]);
    expect(countSecrets(db)).toBe(1);
    expect(variables.source(global, '').variables).toMatchObject([
      { key: 'renamed', initial: 'initialsecret99', current: null },
    ]);
    expect(() => db.prepare("UPDATE variables SET initial_value = 'plain' WHERE key = 'renamed'").run()).toThrow(
      'CHECK',
    );
    variables.save(global, []);
    expect(countSecrets(db)).toBe(0);
  });

  it('turns a secret variable into a readable one and back', async () => {
    const { db, variables } = await stores();
    variables.save(global, [variable('a', { isSecret: true, initial: 'value' })]);
    variables.save(global, [{ ...variables.list(global)[0]!, isSecret: false }]);
    expect(variables.list(global)).toMatchObject([{ isSecret: false, initial: 'value' }]);
    expect(countSecrets(db)).toBe(0);
  });
});

describe('environments', () => {
  it('creates, renames, copies and deletes', async () => {
    const { db, environments, variables } = await stores();
    const id = environments.create('Staging');
    variables.save({ scope: 'environment', id }, [variable('token', { isSecret: true, current: 'secretvalue99' })]);
    const copy = environments.duplicate(id);
    environments.rename(id, 'Test');
    expect(environments.list().map((environment) => environment.name)).toEqual(['Test', 'Staging copy']);
    environments.remove(id);
    expect(countSecrets(db)).toBe(1);
    expect(variables.source({ scope: 'environment', id: copy }, '').variables).toMatchObject([
      { current: 'secretvalue99' },
    ]);
  });
});
