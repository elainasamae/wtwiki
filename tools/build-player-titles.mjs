// The titles a player can wear, in every page language: src/player/titles/<language>.json, { "<title id>": "…" }.
// The game servers send only the id. Names are the game's own (unlocks_achievements.csv, rows "title/<id>"); the page
// shows no title it has no name for. Run by hand after a game update that brings new titles:
//   node tools/build-player-titles.mjs [folder with the CSV file]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { LANGUAGES, languageRows } from './build-mod-names.mjs';

const FILE = 'unlocks_achievements.csv';
// Buttons and headings of the game's own dialog.
const DIALOG = new Set(['title', 'clear_title', 'empty_title', 'no_titles', 'all_titles']);

const { commit } = JSON.parse(await readFile('Data/datamine/vehicles/index.json', 'utf8'));
const source = process.argv[2] ? null : await fetch(`https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/${process.env.DATAMINE_COMMIT || commit}/lang.vromfs.bin_u/lang/${FILE}`);
if (source && !source.ok) throw Error(`${FILE}: ${source.status}`);
const rows = languageRows(source ? await source.text() : await readFile(`${process.argv[2]}/${FILE}`, 'utf8'));

await mkdir('src/player/titles', { recursive: true });
for (const code of ['zh', ...Object.keys(LANGUAGES)]) {
  const titles = {};
  for (const [key, row] of rows) {
    const id = /^title\/([\w-]+)$/.exec(key)?.[1];
    if (id && !DIALOG.has(id) && row.en) titles[id] = row[code] || row.en;
  }
  await writeFile(`src/player/titles/${code}.json`, JSON.stringify(titles, null, 1) + '\n');
  console.log(`${code}: ${Object.keys(titles).length} titles`);
}
