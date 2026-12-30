import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { entryPreloads } from '../tools/entry-preloads.mjs';

function urls(page, search, options = {}, saveData = false) {
  const found = [];
  const document = { createElement: () => ({}), head: { appendChild: link => found.push(link.href) } };
  const html = entryPreloads(page, options);
  runInNewContext(html.slice(8, -9), { URLSearchParams, location: {search}, navigator: {connection: {saveData}}, document });
  return found;
}

test('Preloads request only the active dataset or winrate period', () => {
  assert.deepEqual(urls('winrates','?month=2026-12&view=air',{interval:true}),['/stats/nation-winrates.json?interval=1&mode=air&month=2026-12']);
  assert.deepEqual(urls('winrates','?month=bad&view=nations'),['/stats/nation-winrates.json']);
  assert.deepEqual(urls('winrates','?difficulty=arcade&view=air',{interval:true}),['/stats/nation-winrates.json?interval=1&difficulty=arcade&mode=air']);
  assert.deepEqual(urls('winrates','?difficulty=other',{interval:true}),['/stats/nation-winrates.json?interval=1']);
  assert.equal(urls('gamedata','?dataset=era')[0],'/datamine/era/index.json');
  assert.equal(urls('gamedata','?dataset=../../')[0],'/datamine/ammunition/index.json');
  assert.ok(entryPreloads('home').includes('/api/market/items?top=5'));
  assert.equal(entryPreloads('tree'),'');
});
test('Model hints do not compete with the texture loader or fetch unrelated vehicles', () => {
  const model = { id: 'target', model: '/example.glb', textures: ['/not-needed.webp'] };
  assert.deepEqual(urls('models','',model), [model.model]);
  assert.deepEqual(urls('models','?kind=aviation',model), ['/shot/aircraft/index.json']);
  assert.deepEqual(urls('models','?t=other',model), []);
  assert.deepEqual(urls('paint','?vehicle=ussr_2s38',model), [model.model]);
  assert.deepEqual(urls('paint','?vehicle=another',model), []);
  assert.deepEqual(urls('paint','',model,true), []);
});