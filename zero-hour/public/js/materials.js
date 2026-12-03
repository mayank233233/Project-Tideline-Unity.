const SIZE = 64;

function makeCanvas(kind) {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  const base = {
    concrete: '#89918b',
    floor: '#747d78',
    metal: '#737d79',
    paintedMetal: '#71817b',
    rubber: '#3d4643',
    hazard: '#c29a48'
  };
  ctx.fillStyle = base[kind] || base.concrete;
  ctx.fillRect(0, 0, SIZE, SIZE);

  if (kind === 'concrete' || kind === 'floor' || kind === 'rubber') {
    for (let i = 0; i < 190; i++) {
      const x = (i * 29 + 11) % SIZE;
      const y = (i * 17 + 23) % SIZE;
      const shade = (i % 2) ? 'rgba(20,29,27,0.13)' : 'rgba(235,239,231,0.10)';
      ctx.fillStyle = shade;
      ctx.fillRect(x, y, 1 + (i % 3), 1 + (i % 2));
    }
  }

  if (kind === 'concrete') {
    ctx.strokeStyle = 'rgba(35,44,41,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(1.5, 1.5, 61, 61);
    ctx.beginPath();
    ctx.moveTo(0, 32.5);
    ctx.lineTo(64, 32.5);
    ctx.stroke();
  }

  if (kind === 'floor') {
    ctx.strokeStyle = 'rgba(24,34,31,0.34)';
    ctx.lineWidth = 1;
    for (let i = 16; i < SIZE; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i + 0.5, 0);
      ctx.lineTo(i + 0.5, SIZE);
      ctx.moveTo(0, i + 0.5);
      ctx.lineTo(SIZE, i + 0.5);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(210,213,197,0.13)';
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(SIZE, 8);
    ctx.stroke();
  }

  if (kind === 'metal' || kind === 'paintedMetal') {
    ctx.strokeStyle = 'rgba(20,29,27,0.38)';
    ctx.lineWidth = 1;
    ctx.strokeRect(1.5, 1.5, 61, 61);
    ctx.beginPath();
    ctx.moveTo(0, 21.5);
    ctx.lineTo(SIZE, 21.5);
    ctx.moveTo(0, 43.5);
    ctx.lineTo(SIZE, 43.5);
    ctx.stroke();
    ctx.fillStyle = 'rgba(218,224,214,0.36)';
    for (const x of [6, 58]) {
      for (const y of [6, 32, 58]) {
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.strokeStyle = 'rgba(230,235,223,0.16)';
    ctx.beginPath();
    ctx.moveTo(4, 5);
    ctx.lineTo(60, 5);
    ctx.stroke();
  }

  if (kind === 'rubber') {
    ctx.strokeStyle = 'rgba(5,12,11,0.38)';
    ctx.lineWidth = 2;
    for (let y = 8; y < SIZE; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(SIZE, y);
      ctx.stroke();
    }
  }

  if (kind === 'hazard') {
    ctx.fillStyle = 'rgba(24,29,27,0.88)';
    for (let x = -SIZE; x < SIZE * 2; x += 18) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 10, 0);
      ctx.lineTo(x - 22, SIZE);
      ctx.lineTo(x - 32, SIZE);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(245,218,151,0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(1.5, 1.5, 61, 61);
  }

  return canvas;
}

export function createMaterialLibrary(gl) {
  const textures = Object.create(null);
  const names = ['concrete', 'floor', 'metal', 'paintedMetal', 'rubber', 'hazard'];

  try {
    for (const name of names) {
      const texture = gl.createTexture();
      if (!texture) throw new Error('WebGL texture allocation failed: ' + name);
      textures[name] = texture;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, makeCanvas(name));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    return textures;
  } catch (error) {
    for (const texture of Object.values(textures)) gl.deleteTexture(texture);
    gl.bindTexture(gl.TEXTURE_2D, null);
    console.warn('ZERO HOUR: using untextured fallback materials.', error);
    return Object.create(null);
  }
}
