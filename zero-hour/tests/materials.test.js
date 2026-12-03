import test from 'node:test';
import assert from 'node:assert/strict';
import { createMaterialLibrary } from '../public/js/materials.js';

const MATERIALS = ['concrete', 'floor', 'metal', 'paintedMetal', 'rubber', 'hazard'];

function makeCanvasContext() {
  const calls = [];
  const ctx = {};
  for (const name of [
    'fillRect', 'strokeRect', 'beginPath', 'moveTo', 'lineTo',
    'stroke', 'arc', 'fill', 'closePath'
  ]) {
    ctx[name] = (...args) => calls.push([name, ...args]);
  }
  return { ctx, calls };
}

function installDocument(t, options = {}) {
  const previous = globalThis.document;
  const madeCanvases = [];
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const { ctx, calls } = makeCanvasContext();
      const canvas = {
        width: 0,
        height: 0,
        getContext(kind) {
          assert.equal(kind, '2d');
          return options.noContext ? null : ctx;
        },
        _calls: calls
      };
      madeCanvases.push(canvas);
      return canvas;
    }
  };
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  return madeCanvases;
}

function makeGl(options = {}) {
  let textureCount = 0;
  const created = [];
  const deleted = [];
  const uploads = [];
  const parameters = [];
  const mipmaps = [];
  const bindings = [];
  const gl = {
    TEXTURE_2D: 1,
    UNPACK_FLIP_Y_WEBGL: 2,
    RGBA: 3,
    UNSIGNED_BYTE: 4,
    TEXTURE_WRAP_S: 5,
    TEXTURE_WRAP_T: 6,
    TEXTURE_MAG_FILTER: 7,
    TEXTURE_MIN_FILTER: 8,
    REPEAT: 9,
    LINEAR: 10,
    LINEAR_MIPMAP_LINEAR: 11,
    createTexture() {
      textureCount += 1;
      if (textureCount === options.failTextureAt) return null;
      const texture = { id: textureCount };
      created.push(texture);
      return texture;
    },
    deleteTexture(texture) { deleted.push(texture); },
    bindTexture(target, texture) { bindings.push([target, texture]); },
    pixelStorei() {},
    texImage2D(...args) { uploads.push(args); },
    texParameteri(...args) { parameters.push(args); },
    generateMipmap(target) { mipmaps.push(target); }
  };
  return { gl, created, deleted, uploads, parameters, mipmaps, bindings };
}

test('creates six reusable 64x64 power-of-two material textures', t => {
  const canvases = installDocument(t);
  const mock = makeGl();

  const library = createMaterialLibrary(mock.gl);

  assert.deepEqual(Object.keys(library).sort(), MATERIALS.slice().sort());
  assert.equal(canvases.length, MATERIALS.length);
  assert.equal(mock.created.length, MATERIALS.length);
  assert.equal(mock.uploads.length, MATERIALS.length);
  assert.equal(mock.mipmaps.length, MATERIALS.length);

  for (let i = 0; i < mock.uploads.length; i += 1) {
    const canvas = mock.uploads[i][5];
    assert.equal(canvas.width, 64);
    assert.equal(canvas.height, 64);
    assert.equal(library[MATERIALS[i]], mock.created[i]);
  }

  const wraps = mock.parameters.filter(args =>
    args[1] === mock.gl.TEXTURE_WRAP_S || args[1] === mock.gl.TEXTURE_WRAP_T
  );
  assert.equal(wraps.length, MATERIALS.length * 2);
  assert.ok(wraps.every(args => args[2] === mock.gl.REPEAT));
  assert.equal(
    mock.parameters.filter(args => args[1] === mock.gl.TEXTURE_MIN_FILTER).length,
    MATERIALS.length
  );
});

test('allocation failure deletes partial textures and returns the flat-colour fallback', t => {
  installDocument(t);
  const mock = makeGl({ failTextureAt: 2 });

  const library = createMaterialLibrary(mock.gl);

  assert.deepEqual(Object.keys(library), []);
  assert.equal(mock.created.length, 1);
  assert.deepEqual(mock.deleted, mock.created);
  assert.equal(mock.bindings.at(-1)[1], null);
});

test('missing 2D canvas context falls back without throwing or leaking textures', t => {
  installDocument(t, { noContext: true });
  const mock = makeGl();

  const library = createMaterialLibrary(mock.gl);

  assert.deepEqual(Object.keys(library), []);
  assert.equal(mock.created.length, 1);
  assert.deepEqual(mock.deleted, mock.created);
  assert.equal(mock.bindings.at(-1)[1], null);
});
