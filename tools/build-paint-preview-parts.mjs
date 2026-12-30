// node tools/build-paint-preview-parts.mjs E:/wt-exteriors-all E:/wt-paint-air/work <release/paint/models>
// Only the local viewer needs these slots. Do not add them to draft or export bindings.
import { openSync, readSync, closeSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [ground, air, pinned] = process.argv.slice(2);
const json = (...parts) => JSON.parse(readFileSync(join(...parts), 'utf8'));
const result = {};
function document(path) {
  const fd = openSync(path, 'r');
  try {
    const header = Buffer.alloc(20);
    readSync(fd, header);
    const bytes = Buffer.alloc(header.readUInt32LE(12));
    assert.equal(readSync(fd, bytes), bytes.length);
    return JSON.parse(bytes);
  } finally {
    closeSync(fd);
  }
}
function collect(work, folder, vehicles, planes, refits) {
  const units = json(work, 'job.json').units,
    index = !refits && json(folder, 'index.json');
  for (const [id, row] of Object.entries(vehicles)) {
    const file = planes ? row[4] : row.file,
      slots = planes ? row[5] : row.bindings;
    if (index) assert.equal(file, index[id], id);
    if (refits?.[id]) assert.equal(file, refits[id].source, id);
    const key = file.match(/-([0-9a-f]{12})\.glb$/)[1];
    if (result[key]) continue;
    const doc = document(join(folder, refits?.[id]?.file ?? file));
    const source = json(work, 'geometry', units[id].model, 'materials.json');
    if (refits) {
      for (const [name, part] of Object.entries(slots))
        assert(
          source.some((m) => m.name === name && m.color === part + '_c'),
          id,
        );
      for (const m of doc.materials)
        assert(
          source.some((s) => s.name === m.name),
          id,
        );
    }
    const found = new Set();
    function visit(i, fitting) {
      const node = doc.nodes[i];
      fitting ||= !!node.extras?.aircraftMount && !node.extras.aircraftMountDefault;
      if ((!planes || fitting) && node.mesh !== undefined)
        for (const { material } of doc.meshes[node.mesh].primitives) found.add(material);
      for (const c of node.children ?? []) visit(c, fitting);
    }
    for (const n of doc.scenes[doc.scene ?? 0].nodes) visit(n, false);
    const mappings = [];
    for (const i of found) {
      const m = doc.materials[i];
      if (
        !m?.pbrMetallicRoughness?.baseColorTexture ||
        m.alphaMode === 'BLEND' ||
        /glass|selfillum/.test(m.name) ||
        slots[m.name]
      )
        continue;
      const color = source.find((s) => s.name === m.name)?.color;
      if (!color || !/^[\w.-]+_c$/i.test(color) || /glass|cockpit|pilot|interior/i.test(color))
        continue;
      mappings.push(m.name + '=' + color.toLowerCase());
    }
    if (mappings.length) result[key] = mappings.sort().join(' ');
  }
}
collect(join(ground, 'work'), join(ground, 'exterior'), json('src/paint/catalogue.json'), false);
collect(
  join(ground, 'work'),
  pinned,
  json('src/paint/vehicles.json'),
  false,
  json('src/paint/armor.json'),
);
collect(air, join(air, 'ready'), json('src/paint/aircraft.json').aircraft, true);
writeFileSync('src/paint/preview-parts.json', JSON.stringify(result, null, 1) + '\n');
console.log(Object.keys(result).length, 'model revisions with preview-only parts');
