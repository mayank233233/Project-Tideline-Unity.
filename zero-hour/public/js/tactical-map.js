export const KESTREL_MAP_WIDTH_METRES = 160;
export const KESTREL_MAP_DEPTH_METRES = 120;

export function projectKestrelMapPosition(x, z) {
  if (typeof x !== 'number' || !Number.isFinite(x) ||
      typeof z !== 'number' || !Number.isFinite(z)) {
    throw new TypeError('Kestrel map positions must be finite X/Z coordinates');
  }
  return {
    leftPercent: Math.max(0, Math.min(100, x / KESTREL_MAP_WIDTH_METRES * 100)),
    topPercent: Math.max(0, Math.min(100, z / KESTREL_MAP_DEPTH_METRES * 100))
  };
}

export function kestrelMapHeadingDegrees(yaw) {
  if (typeof yaw !== 'number' || !Number.isFinite(yaw)) {
    throw new TypeError('Kestrel map heading must be finite');
  }
  return yaw * 180 / Math.PI;
}

const MAP_STYLES = `
.zh-tactical-map{
  position:absolute;z-index:3;top:64px;right:16px;
  width:min(210px,28vw);aspect-ratio:4/3;overflow:hidden;
  border:1px solid rgba(194,211,203,.58);background:rgba(8,15,17,.88);
  box-shadow:0 5px 20px rgba(0,0,0,.42);pointer-events:none;contain:layout paint;
}
.zh-tactical-map[hidden]{display:none!important}
.zh-tactical-map img{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:fill;opacity:.92}
.zh-tactical-map-title{position:absolute;z-index:2;top:4px;left:5px;padding:3px 4px;background:rgba(8,15,17,.8);color:#e2e9e5;font:7px monospace;letter-spacing:.7px}
.zh-tactical-map-site{position:absolute;z-index:3;display:grid;place-items:center;width:13px;height:13px;transform:translate(-50%,-50%);border:1px solid #f0d18e;border-radius:50%;background:rgba(33,44,43,.92);color:#f2d99f;font:700 8px monospace;box-shadow:0 0 5px rgba(0,0,0,.65)}
.zh-tactical-map-site.site-a{left:78.75%;top:19.17%}
.zh-tactical-map-site.site-b{left:76.875%;top:81.67%}
.zh-tactical-map-site.active{border-color:#fff3c9;background:#b98d48;color:#10191d;box-shadow:0 0 0 3px rgba(225,190,119,.28),0 0 12px rgba(225,190,119,.8)}
.zh-tactical-map-player{position:absolute;z-index:5;left:50%;top:50%;width:11px;height:15px;background:#e9d49a;border:1px solid #253238;clip-path:polygon(50% 0,100% 100%,50% 78%,0 100%);filter:drop-shadow(0 0 2px #10191d);transform:translate(-50%,-50%);transform-origin:50% 50%}
.zh-tactical-teammate{position:absolute;z-index:4;width:7px;height:7px;border:1px solid #0d1a1e;border-radius:50%;background:#7ed0bd;box-shadow:0 0 4px rgba(126,208,189,.7);transform:translate(-50%,-50%)}
@media(max-width:520px){
  .zh-tactical-map{top:54px;right:10px;width:min(145px,38vw);border-color:rgba(194,211,203,.46)}
  .zh-tactical-map-title{font-size:6px;letter-spacing:.35px}
  .zh-tactical-map-site{width:11px;height:11px;font-size:7px}
  .zh-tactical-map-player{width:9px;height:12px}
  .zh-tactical-teammate{width:6px;height:6px}
}
@media(orientation:landscape) and (max-height:430px){.zh-tactical-map{top:49px;right:10px;width:128px}}
`;

export function createKestrelTacticalMap(documentRef = document) {
  if (!documentRef || typeof documentRef.createElement !== 'function') {
    throw new TypeError('A browser document is required to create the Kestrel tactical map');
  }
  const shell = documentRef.getElementById('game-shell') || documentRef.body;
  if (!shell) throw new Error('ZERO HOUR game shell is unavailable');

  const style = documentRef.createElement('style');
  style.textContent = MAP_STYLES;
  documentRef.head.appendChild(style);

  const root = documentRef.createElement('aside');
  root.className = 'zh-tactical-map';
  root.setAttribute('aria-label', 'Kestrel Lock tactical map');
  root.hidden = true;

  const image = documentRef.createElement('img');
  image.src = new URL('../assets/kestrel/kestrel_lock_minimap.svg', import.meta.url).href;
  image.alt = 'North-up Kestrel Lock map showing routes and relay sites';
  root.appendChild(image);

  const title = documentRef.createElement('span');
  title.className = 'zh-tactical-map-title';
  title.textContent = 'KESTREL LOCK · NORTH UP';
  root.appendChild(title);

  const makeSite = (id, label, className) => {
    const site = documentRef.createElement('span');
    site.id = id;
    site.className = 'zh-tactical-map-site ' + className;
    site.textContent = label;
    site.setAttribute('aria-label', 'Relay site ' + label);
    root.appendChild(site);
    return site;
  };
  const siteA = makeSite('tactical-map-site-a', 'A', 'site-a');
  const siteB = makeSite('tactical-map-site-b', 'B', 'site-b');

  const playerMarker = documentRef.createElement('span');
  playerMarker.className = 'zh-tactical-map-player';
  playerMarker.setAttribute('aria-hidden', 'true');
  root.appendChild(playerMarker);

  const teammateLayer = documentRef.createElement('div');
  teammateLayer.setAttribute('aria-hidden', 'true');
  root.appendChild(teammateLayer);
  shell.appendChild(root);

  const teammateMarkers = new Map();
  function update({ visible, position, yaw, objective, teammates = [] }) {
    root.hidden = !visible;
    if (!visible) return;

    if (position && playerMarker) {
      const projected = projectKestrelMapPosition(position.x, position.z);
      playerMarker.style.left = projected.leftPercent + '%';
      playerMarker.style.top = projected.topPercent + '%';
      playerMarker.style.transform =
        'translate(-50%,-50%) rotate(' + kestrelMapHeadingDegrees(yaw) + 'deg)';
      playerMarker.hidden = false;
    } else {
      playerMarker.hidden = true;
    }

    const activeSite = objective &&
      ['arming', 'active', 'disarming'].includes(objective.phase)
      ? objective.siteId : null;
    siteA.classList.toggle('active', activeSite === 'site_a');
    siteB.classList.toggle('active', activeSite === 'site_b');

    const present = new Set();
    for (const teammate of teammates) {
      if (!teammate || typeof teammate.id !== 'string') continue;
      present.add(teammate.id);
      let marker = teammateMarkers.get(teammate.id);
      if (!marker) {
        marker = documentRef.createElement('span');
        marker.className = 'zh-tactical-teammate';
        marker.setAttribute('aria-hidden', 'true');
        teammateLayer.appendChild(marker);
        teammateMarkers.set(teammate.id, marker);
      }
      const projected = projectKestrelMapPosition(teammate.x, teammate.z);
      marker.style.left = projected.leftPercent + '%';
      marker.style.top = projected.topPercent + '%';
    }
    for (const [id, marker] of teammateMarkers) {
      if (present.has(id)) continue;
      marker.remove();
      teammateMarkers.delete(id);
    }
  }

  return Object.freeze({
    update,
    get element() { return root; },
    dispose() {
      root.remove();
      style.remove();
      teammateMarkers.clear();
    }
  });
}
