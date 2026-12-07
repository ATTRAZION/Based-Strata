/* One Basalt profile, several packages: which one is served, and the context each of them keeps. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONTEXTS, readSettings, runConfiguration, writeSettings } from '../server/basalt-settings.mjs';
import { createBasaltRuntime } from '../server/basalt-runtime.mjs';

const VALUES = { context: 262144, drafting: 'auto', profile: 'work', vision: true, ramReserve: 10240, vramReserve: 1024, idleUnload: 600 };
const PROFILE = {
  version: 2,
  models: [
    { alias: 'Qwen4-35B-A3B', model: 'Qwen4-35B-A3B-NVFP4.basalt', 'max-context': 1048576, kv: 'int8', vision: 'dynamic' },
    { alias: 'Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S', model: 'Qwen3.8-FN-GSQ-RCO-IQ3_S.basalt', 'max-context': 262144, kv: 'int8', vision: 'dynamic' },
  ],
  engine: { 'ram-reserve-mib': 10240, 'vram-reserve-mib': 1344 },
  server: { host: '127.0.0.1', port: 18510, lazy: true },
};
const FN = 'Qwen3.8-Flash-Next-GSQ-RCO-IQ3_S';

test('the menu carries the million-token window the newer packages hold', () => {
  assert(CONTEXTS.includes(1048576));
  assert(CONTEXTS.filter(size => size > 1048576).length === 0, 'nothing above what any engine can be asked for');
});

test('the settings keep which package was chosen and what length each of them was given', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'basalt-models-')), 'basalt-settings.json');
  writeFileSync(file, JSON.stringify({
    values: { ...VALUES, context: 1048576 }, presets: [], modelId: 'Qwen4-35B-A3B',
    contextsByModel: { 'Qwen4-35B-A3B': 1048576, [FN]: 262144, 'Gone-Package': 40000 },
  }));
  const saved = readSettings(file, VALUES);
  assert.equal(saved.modelId, 'Qwen4-35B-A3B');
  assert.equal(saved.contextsByModel[FN], 262144);
  assert(!('Gone-Package' in saved.contextsByModel), 'a length outside the menu is not carried along');
  const back = writeSettings(file, saved, { values: VALUES, modelId: FN, contextsByModel: saved.contextsByModel });
  assert.equal(back.modelId, FN);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).contextsByModel['Qwen4-35B-A3B'], 1048576);
});

test('the run configuration registers every package of the profile with its own ceiling', () => {
  const dir = mkdtempSync(join(tmpdir(), 'basalt-run-'));
  const configPath = join(dir, 'basalt_config.json');
  writeFileSync(configPath, JSON.stringify(PROFILE));
  const run = runConfiguration(PROFILE, configPath, { ...VALUES, contextsByModel: { 'Qwen4-35B-A3B': 1048576 } });
  assert.deepEqual(run.models.map(model => model.alias), PROFILE.models.map(model => model.alias));
  assert(run.models.every(model => model.model.startsWith(dir)), 'the package is named by a full path');
  assert.equal(run.models[0]['max-context'], 1048576);
  assert.equal(run.models[1]['max-context'], 262144);
  // The million-token package was trained for its length: YaRN would only cost it quality.
  assert(!('rope-scaling' in run.models[0]), 'Qwen4 takes its own length without YaRN');
  const over = runConfiguration(PROFILE, configPath, { ...VALUES, context: 786432 });
  assert.equal(over.models[1]['max-context'], 262144, 'a package is never asked for more than it holds');
});

test('the card lists every package, and choosing another one is remembered with its own context', async () => {
  const root = mkdtempSync(join(tmpdir(), 'basalt-switch-'));
  const dataDir = join(root, 'data');
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(join(root, 'Qwen4-35B-A3B-NVFP4.basalt'), '');
  writeFileSync(join(root, 'Qwen3.8-FN-GSQ-RCO-IQ3_S.basalt'), '');
  const configPath = join(root, 'basalt_config.json');
  writeFileSync(configPath, JSON.stringify(PROFILE));
  const settingsFile = join(dataDir, 'basalt-settings.json');
  writeFileSync(settingsFile, JSON.stringify({
    values: VALUES, presets: [], modelId: FN, contextsByModel: { 'Qwen4-35B-A3B': 1048576, [FN]: 262144 },
  }));
  const installFile = join(root, 'basalt-local.json');
  writeFileSync(installFile, JSON.stringify({ config: 'basalt_config.json', port: 51399, release: root, python: join(root, 'python.exe') }));

  let released = 0;
  const basalt = createBasaltRuntime({ installFile, dataDir, modelsDir: join(root, 'models'),
    releaseStrata: () => { released++; }, strataInUse: () => false });
  try {
    const first = await basalt.state();
    assert.equal(first.model.id, FN);
    assert.deepEqual(first.models.map(model => model.id), ['Qwen4-35B-A3B', FN]);
    assert(first.models.every(model => !model.packageMissing && model.packagePath.endsWith('.basalt')), 'both packages are on the machine');
    assert(!first.contexts.includes(1048576), 'the 256K package is not offered a million tokens');
    assert.equal(first.running, false);
    assert.equal(released, 0, 'choosing a model never starts the engine by itself');

    const picked = await basalt.selectModel('Qwen4-35B-A3B');
    assert.equal(picked.model.id, 'Qwen4-35B-A3B');
    assert.equal(picked.settings.context, 1048576, 'the model keeps the window it was last given');
    assert(picked.contexts.includes(1048576));
    assert(picked.packagePath.endsWith('Qwen4-35B-A3B-NVFP4.basalt'));
    assert.equal(JSON.parse(readFileSync(settingsFile, 'utf8')).modelId, 'Qwen4-35B-A3B');

    const back = await basalt.selectModel(FN);
    assert.equal(back.settings.context, 262144, 'and the way back keeps the old window');
    assert.equal(released, 0, 'still no engine started');

    await assert.rejects(() => basalt.selectModel('Not-In-The-Profile'), /not in this Basalt profile/);
  } finally { await basalt.close(); }
});

test('a profile whose packages share a name is refused before anything is started', () => {
  const root = mkdtempSync(join(tmpdir(), 'basalt-dup-'));
  writeFileSync(join(root, 'basalt_config.json'), JSON.stringify({ ...PROFILE, models: [PROFILE.models[0], { ...PROFILE.models[1], alias: 'Qwen4-35B-A3B' }] }));
  const installFile = join(root, 'basalt-local.json');
  writeFileSync(installFile, JSON.stringify({ config: 'basalt_config.json', port: 51401, release: root, python: join(root, 'python.exe') }));
  assert.throws(() => createBasaltRuntime({ installFile, dataDir: join(root, 'data'), modelsDir: root,
    releaseStrata: () => {}, strataInUse: () => false }), /named models/);
});

test('a package of the profile that was never copied is marked in the list, not hidden', async () => {
  const root = mkdtempSync(join(tmpdir(), 'basalt-absent-'));
  writeFileSync(join(root, 'Qwen3.8-FN-GSQ-RCO-IQ3_S.basalt'), '');
  const configPath = join(root, 'basalt_config.json');
  writeFileSync(configPath, JSON.stringify(PROFILE));
  const installFile = join(root, 'basalt-local.json');
  writeFileSync(installFile, JSON.stringify({ config: 'basalt_config.json', port: 51403, release: root, python: join(root, 'python.exe') }));
  const basalt = createBasaltRuntime({ installFile, dataDir: join(root, 'data'), modelsDir: join(root, 'models'),
    releaseStrata: () => {}, strataInUse: () => false });
  try {
    const state = await basalt.state();
    assert.equal(state.models.find(model => model.id === 'Qwen4-35B-A3B').packageMissing, true);
    assert.equal(state.models.find(model => model.id === FN).packageMissing, false);
  } finally { await basalt.close(); }
});
