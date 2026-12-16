import { WebSocket } from 'ws';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const endpoint = process.env.CHROME_CDP_ENDPOINT || 'http://127.0.0.1:9222';
const baseUrl = (process.env.ZERO_HOUR_BASE_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
const maxWaitMs = 30_000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function findPageTarget() {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(endpoint + '/json/list');
      if (response.ok) {
        const targets = await response.json();
        const page = targets.find(target =>
          target.type === 'page' &&
          typeof target.webSocketDebuggerUrl === 'string' &&
          target.url.includes('/browser-smoke.html')
        );
        if (page) return page;
      }
    } catch {}
    await sleep(100);
  }
  throw new Error('Chrome DevTools page target did not become available');
}

async function createPageTarget(url = 'about:blank') {
  const response = await fetch(endpoint + '/json/new?' + encodeURIComponent(url), {
    method: 'PUT'
  });
  if (!response.ok) {
    throw new Error('Could not create a second Chromium page target: HTTP ' + response.status);
  }
  return response.json();
}

function connectCdp(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let nextId = 0;
    let closed = false;
    socket.once('open', () => resolve({
      socket,
      command(method, params = {}, timeoutMs = 5000) {
        if (closed || socket.readyState !== WebSocket.OPEN) {
          return Promise.reject(new Error('Chrome DevTools connection is not open'));
        }
        const id = ++nextId;
        return new Promise((commandResolve, commandReject) => {
          const timer = setTimeout(() => {
            pending.delete(id);
            commandReject(new Error('Chrome DevTools command timed out: ' + method));
          }, timeoutMs);
          pending.set(id, {
            resolve: value => { clearTimeout(timer); commandResolve(value); },
            reject: error => { clearTimeout(timer); commandReject(error); }
          });
          socket.send(JSON.stringify({ id, method, params }), error => {
            if (!error) return;
            const entry = pending.get(id);
            pending.delete(id);
            if (entry) entry.reject(error);
          });
        });
      },
      close() {
        closed = true;
        for (const entry of pending.values()) entry.reject(new Error('Chrome DevTools connection closed'));
        pending.clear();
        socket.close();
      }
    }));
    socket.on('message', raw => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
      if (!message.id) return;
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message || 'Chrome DevTools command failed'));
      else entry.resolve(message);
    });
    socket.once('error', reject);
    socket.once('close', () => {
      closed = true;
      for (const entry of pending.values()) entry.reject(new Error('Chrome DevTools socket closed'));
      pending.clear();
    });
  });
}

async function evaluate(cdp, expression) {
  const response = await cdp.command('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true
  });
  if (response.result?.exceptionDetails) {
    throw new Error(response.result.exceptionDetails.text || 'browser evaluation failed');
  }
  return response.result?.result?.value;
}

async function waitForValue(cdp, expression, predicate, label, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let value = null;
  while (Date.now() < deadline) {
    value = await evaluate(cdp, expression);
    if (predicate(value)) return value;
    await sleep(100);
  }
  throw new Error(label + ' timed out: ' + JSON.stringify(value));
}


async function runGraphicsCompatibilitySmoke() {
  // Attach before navigation so module-load, network and runtime failures are captured.
  const compatibilityTarget = await createPageTarget('about:blank');
  const compatibilityCdp = await connectCdp(compatibilityTarget.webSocketDebuggerUrl);
  try {
    const diagnosticEvents = [];
    compatibilityCdp.socket.on('message', raw => {
      let message;
      try { message = JSON.parse(raw.toString()); } catch { return; }
      if (message.id) return;
      const method = message.method || '';
      if (
        method === 'Runtime.exceptionThrown' ||
        method === 'Log.entryAdded' ||
        method === 'Network.loadingFailed' ||
        (method === 'Network.responseReceived' &&
          /compatibility|graphics-compatibility|babylon/i.test(message.params?.response?.url || ''))
      ) {
        diagnosticEvents.push(message);
      }
    });

    await compatibilityCdp.command('Runtime.enable');
    await compatibilityCdp.command('Log.enable');
    await compatibilityCdp.command('Network.enable');
    await compatibilityCdp.command('Page.enable');
    await compatibilityCdp.command('Page.navigate', {
      url: baseUrl + '/compatibility.html'
    });

    const pageState = await waitForValue(
      compatibilityCdp,
      '(() => { const s = window.__zeroHourCompatibility; const status = document.getElementById("status"); const report = document.getElementById("report"); return { url:location.href, readyState:document.readyState, stateExists:typeof s !== "undefined" && s !== null, webGLVersion:s?.engine?.webGLVersion ?? null, probe:s?.initialProbe ?? null, latestReport:s?.latestReport ?? null, statusText:status?.textContent ?? null, reportText:report?.textContent ?? null, babylonLoaded:!!(window.BABYLON && window.BABYLON.Engine) }; })()',
      value => value && (
        (value.url || '').includes('/compatibility.html') &&
        value.readyState === 'complete'
      ),
      'Standalone Babylon.js WebGL 1 compatibility page initialization',
      20_000
    );

    const probeStatus = pageState.probe?.status || pageState.latestReport?.webGL1?.status || null;
    if (probeStatus !== 'webgl1-basic-pass' || pageState.webGLVersion !== 1) {
      throw new Error(
        'Standalone WebGL 1 compatibility page did not pass: ' +
        JSON.stringify({
          readyState: pageState.readyState,
          stateExists: pageState.stateExists,
          webGLVersion: pageState.webGLVersion,
          probe: pageState.probe,
          latestReport: pageState.latestReport,
          statusText: pageState.statusText,
          reportText: pageState.reportText,
          babylonLoaded: pageState.babylonLoaded,
          events: diagnosticEvents.slice(-20)
        })
      );
    }

    const result = {
      webGLVersion: pageState.webGLVersion,
      status: probeStatus,
      renderer: pageState.latestReport?.capabilities?.renderer || null,
      backend: pageState.latestReport?.capabilities?.rendererBackend || null
    };
    process.stdout.write(
      'ZERO HOUR WebGL 1 compatibility smoke passed: ' + JSON.stringify(result) + '\n'
    );
  } finally {
    try { await compatibilityCdp.command('Page.close'); } catch {}
    compatibilityCdp.close();
  }
}

async function runMobileClientSmoke(cdp) {
  await cdp.command('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 1, mobile: true
  });
  await cdp.command('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp.command('Page.navigate', { url: baseUrl + '/?map=kestrel-lock&ci-smoke=1' });

  await waitForValue(cdp,
    '(() => { const r = window.__zeroHour; return r && { ready:r.ready, scene:r.environmentVersion, loaded:r.assetLoaded }; })()',
    value => value && value.ready && value.scene === 'kestrel' && value.loaded,
    'Mobile Kestrel client boot'
  );

  await evaluate(cdp, "document.getElementById('create-session-button').click()");
  const created = await waitForValue(cdp,
    '(() => { const n = window.__zeroHour && window.__zeroHour.network; return n && n.connected ? { sessionId:n.sessionId, playerId:n.playerId || null } : null; })()',
    value => value && /^[A-F0-9]{12}$/.test(value.sessionId || '') &&
      /^[a-f0-9]{16}$/.test(value.playerId || ''),
    'Mobile client session creation'
  );

  const peerSockets = [];
  let latestPeerSnapshot = null;
  let countdownEvidence = null;
  let resolveFullRoster;
  const fullRosterSnapshot = new Promise(resolve => { resolveFullRoster = resolve; });
  let resolveNineReady;
  const nineReadySnapshot = new Promise(resolve => { resolveNineReady = resolve; });

  async function joinDesktopProtocolPeer(index) {
    const socket = new WebSocket(baseUrl.replace(/^http/, 'ws') + '/ws');
    peerSockets.push(socket);
    return await new Promise((resolve, reject) => {
      let settled = false;
      const acknowledgedCountdownRounds = new Set();
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Desktop protocol peer ' + index + ' join timed out'));
        }
      }, 10000);
      socket.once('open', () => socket.send(JSON.stringify({
        type: 'join', sessionId: created.sessionId, mapId: 'kestrel-lock'
      })));
      socket.on('message', raw => {
        let message;
        try { message = JSON.parse(raw.toString()); }
        catch {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(new Error('Desktop protocol peer ' + index + ' received malformed JSON'));
          }
          return;
        }
        if (message.type === 'snapshot' && message.round?.phase === 'countdown' &&
            Number.isSafeInteger(message.round.number) &&
            !acknowledgedCountdownRounds.has(message.round.number)) {
          acknowledgedCountdownRounds.add(message.round.number);
          socket.send(JSON.stringify({
            type: 'countdown-ack', round: message.round.number
          }));
        }
        if (index === 0 && message.type === 'snapshot') {
          latestPeerSnapshot = message;
          if (message.round?.phase === 'countdown' &&
              message.countdownReadyCount === 10 &&
              Number.isFinite(message.round.startsAt)) {
            countdownEvidence = {
              round: message.round.number,
              countdownReadyCount: message.countdownReadyCount,
              startsAt: message.round.startsAt
            };
          }
          if (message.players?.length === 10) resolveFullRoster(message);
          if (message.players?.length === 10 && message.round?.phase === 'waiting' && message.readyCount === 9) resolveNineReady(message);
        }
        if (!settled && message.type === 'joined') {
          settled = true;
          clearTimeout(timer);
          resolve(message);
        } else if (!settled && message.type === 'error') {
          settled = true;
          clearTimeout(timer);
          reject(new Error('Desktop protocol peer ' + index + ' rejected: ' + message.code));
        }
      });
      socket.once('error', error => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(error);
        }
      });
    });
  }

  try {
    for (let index = 0; index < 9; index++) {
      const joined = await joinDesktopProtocolPeer(index);
      if (joined.sessionId !== created.sessionId || joined.mapId !== 'kestrel-lock') {
        throw new Error('Desktop protocol peer ' + index + ' joined a different map/session');
      }
    }
    const rosterSnapshot = await Promise.race([
      fullRosterSnapshot,
      sleep(10000).then(() => {
        throw new Error('Ten-player Kestrel snapshot timed out: ' +
          JSON.stringify(latestPeerSnapshot?.players?.length ?? null));
      })
    ]);
    const rosterTeams = {
      attackers: rosterSnapshot.players.filter(player => player.team === 'attackers').length,
      defenders: rosterSnapshot.players.filter(player => player.team === 'defenders').length
    };
    const rosterIds = new Set(rosterSnapshot.players.map(player => player.id));
    if (rosterSnapshot.players.length !== 10 || rosterIds.size !== 10 ||
        rosterTeams.attackers !== 5 || rosterTeams.defenders !== 5 ||
        !rosterIds.has(created.playerId) || rosterSnapshot.readyCount !== 0 ||
        rosterSnapshot.round?.phase !== 'waiting') {
      throw new Error('Desktop peers did not produce an authoritative waiting 5v5 roster: ' +
        JSON.stringify({ count: rosterSnapshot.players.length, rosterTeams,
          readyCount: rosterSnapshot.readyCount, phase: rosterSnapshot.round?.phase }));
    }

    for (const socket of peerSockets) socket.send(JSON.stringify({ type: 'ready' }));
    const nineReady = await Promise.race([
      nineReadySnapshot,
      sleep(10000).then(() => {
        throw new Error('Kestrel lobby did not remain waiting at 9/10 ready: ' +
          JSON.stringify({ readyCount: latestPeerSnapshot?.readyCount,
            phase: latestPeerSnapshot?.round?.phase }));
      })
    ]);
    if (nineReady.readyCount !== 9 || nineReady.round?.phase !== 'waiting') {
      throw new Error('Kestrel first-round gate did not hold at 9/10 ready');
    }

    await evaluate(cdp, "document.getElementById('start-button').click()");
    const controls = await waitForValue(cdp,
      '(() => { const ids=["mobile-controls","touch-move-zone","touch-look-zone","touch-interact","touch-fire"]; const nodes=ids.map(id=>document.getElementById(id)); return { playing:document.body.classList.contains("playing"), coarse:matchMedia("(pointer: coarse)").matches, visible:nodes.every(n=>n && getComputedStyle(n).display!=="none"), rects:nodes.map(n=>{const r=n.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom];}), remote:window.__zeroHour.network.remotePlayerCount, predicted:window.__zeroHour.network.predictedPosition, round:window.__zeroHour.network.round, readyCount:window.__zeroHour.network.kestrelReadyCount, roundStatus:document.getElementById("round-status")?.textContent, roundScore:document.getElementById("round-score")?.textContent, objective:window.__zeroHour.network.objective, objectiveStatus:document.getElementById("objective-status")?.textContent, trainingTargetsHidden:getComputedStyle(document.getElementById("targets-left")).display==="none", trainingScoreHidden:getComputedStyle(document.querySelector(".score-panel")).display==="none", missionLabel:document.querySelector(".mission-label")?.textContent, objectivePrompt:document.querySelector(".objective")?.firstChild?.textContent?.trim() }; })()',
      value => value && value.playing && value.coarse && value.visible &&
        value.remote === 9 && value.predicted && value.readyCount === 10 &&
        countdownEvidence?.round === 1 && countdownEvidence.countdownReadyCount === 10 &&
        value.round?.phase === 'live' && value.round.number === 1 && value.roundStatus === 'ROUND 1 · LIVE' &&
        value.roundScore === 'ALPHA 0  —  0 BRAVO' &&
        value.trainingTargetsHidden && value.trainingScoreHidden &&
        value.missionLabel?.includes('COMPETITIVE 5V5') &&
        value.objectivePrompt?.startsWith('Restore a relay, isolate it') &&
        value.objective?.phase === 'idle' &&
        value.objectiveStatus?.startsWith('RESTORE A RELAY'),
      'Mobile controls and nine remote players in shared session'
    );

    const tacticalMapEvidence = await waitForValue(cdp,
      '(() => { const map=document.querySelector(".zh-tactical-map"); const image=map?.querySelector("img"); const player=map?.querySelector(".zh-tactical-map-player"); const teammateMarkers=map?.querySelectorAll(".zh-tactical-teammate") || []; const siteA=map?.querySelector("#tactical-map-site-a"); const siteB=map?.querySelector("#tactical-map-site-b"); const playerLeft=player ? Number.parseFloat(player.style.left) : NaN; const playerTop=player ? Number.parseFloat(player.style.top) : NaN; return { exists:!!map, visible:!!map && !map.hidden, imageLoaded:!!image && image.complete && image.naturalWidth>0, playerVisible:!!player && !player.hidden, playerInside:playerLeft>=0 && playerLeft<=100 && playerTop>=0 && playerTop<=100, teammateCount:teammateMarkers.length, siteA:siteA?.textContent || null, siteB:siteB?.textContent || null }; })()',
      value => value && value.exists && value.visible && value.imageLoaded &&
        value.playerVisible && value.playerInside && value.teammateCount === 4 &&
        value.siteA === 'A' && value.siteB === 'B',
      'Live Kestrel tactical map, local marker, four teammate markers and both relay sites'
    );
    process.stdout.write(
      'Kestrel tactical map smoke passed: ' + JSON.stringify(tacticalMapEvidence) + '\\n'
    );

    const remoteAvatarModels = await waitForValue(cdp,
      '(() => { const scene=window.__zeroHour?.scene; if (!scene) return null; const meshes=scene.meshes.filter(mesh => mesh.parent?.name?.startsWith("remote-player-")); const roots=[...new Set(meshes.map(mesh => mesh.parent))]; return { rootCount:roots.length, meshCount:meshes.length, perRoot:roots.map(root => ({ name:root.name, body:meshes.filter(mesh => mesh.parent===root && mesh.name.startsWith("remote-body-")).length, head:meshes.filter(mesh => mesh.parent===root && mesh.name.startsWith("remote-head-")).length })) }; })()',
      value => value && value.rootCount === 9 &&
        value.perRoot.every(root => root.body >= 1 && root.head >= 1),
      'Nine remote avatars with body and head assemblies in the Babylon scene'
    );

    const performanceEvidence = await waitForValue(cdp,
      '(() => { const p=window.__zeroHour?.performance; const c=p?.context; return c ? { mapId:c.mapId, mode:c.mode, renderScale:c.renderScale, outputResolution:c.outputResolution, internalResolution:c.internalResolution, browser:c.browser?.userAgent, webGLVersion:c.graphicsCapabilities?.webGLVersion, graphicsAvailable:c.graphicsCapabilities?.available, downloadAvailable:typeof window.__zeroHour.downloadPerformanceReport === "function" } : null; })()',
      value => value && value.mapId === 'kestrel-lock' &&
        value.mode === 'competitive-5v5' &&
        Number.isFinite(value.renderScale) && value.renderScale > 0 &&
        Array.isArray(value.outputResolution) && value.outputResolution.length === 2 &&
        value.outputResolution.every(Number.isFinite) &&
        Array.isArray(value.internalResolution) && value.internalResolution.length === 2 &&
        value.internalResolution.every(Number.isFinite) &&
        Boolean(value.browser) && value.webGLVersion === 1 &&
        value.graphicsAvailable === true && value.downloadAvailable,
      'Gameplay performance report includes map, mode, scale, resolution, browser and WebGL context'
    );

    const movePoint = await evaluate(cdp,
      '(() => { const r=document.getElementById("touch-move-zone").getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()');
    const beforeMove = controls.predicted;
    await cdp.command('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: movePoint.x, y: movePoint.y, id: 1 }]
    });
    await cdp.command('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: movePoint.x, y: movePoint.y - 32, id: 1 }]
    });
    for (let tick = 0; tick < 3; tick++) {
      await evaluate(cdp, 'window.__zeroHour.network.advanceSimulationForTest(0.05)');
    }
    const moved = await waitForValue(cdp,
      'window.__zeroHour.network.predictedPosition',
      value => value && Math.hypot(value.x-beforeMove.x, value.z-beforeMove.z) > 0.05,
      'Touch joystick prediction'
    );
    await cdp.command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    const lookPoint = await evaluate(cdp,
      '(() => { const r=document.getElementById("touch-look-zone").getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()');
    const yawBefore = await evaluate(cdp, 'window.__zeroHour.camera.rotation.y');
    await cdp.command('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: lookPoint.x, y: lookPoint.y, id: 2 }]
    });
    await cdp.command('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: lookPoint.x + 24, y: lookPoint.y, id: 2 }]
    });
    await sleep(100);
    const yawAfter = await evaluate(cdp, 'window.__zeroHour.camera.rotation.y');
    await cdp.command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    if (!Number.isFinite(yawAfter) || Math.abs(yawAfter - yawBefore) < 0.01) {
      throw new Error('Touch drag-look did not rotate the Kestrel camera');
    }

    const interactPoint = await evaluate(cdp,
      '(() => { const r=document.getElementById("touch-interact").getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()');
    await cdp.command('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: interactPoint.x, y: interactPoint.y, id: 4 }]
    });
    let interactionHeld;
    try {
      interactionHeld = await waitForValue(cdp,
        'window.__zeroHour.network.interactionHeld',
        value => value === true,
        'Mobile relay interaction hold'
      );
    } catch (error) {
      const interactionDiagnostic = await evaluate(cdp,
        '(() => { const n=document.getElementById("touch-interact"); const r=n?.getBoundingClientRect(); return { held:window.__zeroHour.network.interactionHeld, connected:window.__zeroHour.network.connected, alive:window.__zeroHour.network.alive, round:window.__zeroHour.network.round?.phase, display:n?getComputedStyle(n).display:null, className:n?.className, rect:r?[r.left,r.top,r.right,r.bottom]:null, touchAction:n?getComputedStyle(n).touchAction:null }; })()');
      throw new Error(error.message + ' | interaction=' + JSON.stringify(interactionDiagnostic));
    }
    await evaluate(cdp, 'window.__zeroHour.network.advanceSimulationForTest(0.05)');
    await cdp.command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const interactionReleased = await waitForValue(cdp,
      'window.__zeroHour.network.interactionHeld',
      value => value === false,
      'Mobile relay interaction release'
    );

    const firePoint = await evaluate(cdp,
      '(() => { const r=document.getElementById("touch-fire").getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}; })()');
    await cdp.command('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: firePoint.x, y: firePoint.y, id: 3 }]
    });
    await cdp.command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

    await cdp.command('Emulation.setDeviceMetricsOverride', {
      width: 844, height: 390, deviceScaleFactor: 1, mobile: true
    });
    await sleep(150);
    const landscape = await evaluate(cdp,
      '(() => { const ids=["touch-move-zone","touch-look-zone","touch-interact","touch-fire"]; const rects=ids.map(id=>{const r=document.getElementById(id).getBoundingClientRect();return [r.left,r.top,r.right,r.bottom];}); return { width:innerWidth,height:innerHeight,visible:ids.every(id=>getComputedStyle(document.getElementById(id)).display!=="none"),inside:rects.every(r=>r[0]>=0&&r[1]>=0&&r[2]<=innerWidth&&r[3]<=innerHeight),rects }; })()');
    if (!landscape.visible || !landscape.inside) {
      throw new Error('Mobile landscape controls overflowed the viewport: ' + JSON.stringify(landscape));
    }

    let authoritative;
    try {
      authoritative = await waitForValue(cdp,
        'window.__zeroHour.network.predictedPosition',
        value => latestPeerSnapshot && latestPeerSnapshot.players &&
          latestPeerSnapshot.players.some(player => player.id === created.playerId &&
            player.lastProcessedInputSequence >= 1 &&
            player.z > beforeMove.z + 0.05 &&
            Math.hypot(player.x-beforeMove.x, player.z-beforeMove.z) > 0.05),
        'Server-authoritative mobile movement replication'
      );
    } catch (error) {
      const serverPlayer = latestPeerSnapshot?.players?.find(player => player.id === created.playerId) ?? null;
      const browserState = await evaluate(cdp,
        '(() => { const n=window.__zeroHour.network; return { sent:n.lastSentInputSequence, acknowledged:n.lastAcknowledgedInputSequence, authoritative:n.authoritativePosition, predicted:n.predictedPosition, received:n.receivedMessageCount, lastMessage:n.lastReceivedMessageType, status:document.getElementById("network-status")?.textContent }; })()');
      throw new Error(error.message + ' | peer snapshot=' + JSON.stringify(serverPlayer) +
        ' | browser network=' + JSON.stringify(browserState));
    }
    process.stdout.write('Mobile 5v5 browser smoke passed: ' + JSON.stringify({
      sessionId: created.sessionId,
      mapId: 'kestrel-lock',
      totalPlayers: rosterSnapshot.players.length,
      rosterTeams,
      round: controls.round,
      readyCount: controls.readyCount,
      countdownEvidence,
      roundStatus: controls.roundStatus,
      roundScore: controls.roundScore,
      remotePlayerCount: controls.remote,
      performanceEvidence,
      portraitControlsVisible: controls.visible,
      interactionHeld,
      interactionReleased,
      joystickPredictedPosition: moved,
      lookYawDelta: yawAfter - yawBefore,
      authoritativePosition: authoritative,
      landscape
    }) + '\n');
  } finally {
    for (const socket of peerSockets) {
      if (socket.readyState < WebSocket.CLOSING) socket.close(1000, 'Mobile 5v5 smoke complete');
    }
    await cdp.command('Emulation.setTouchEmulationEnabled', { enabled: false });
    await cdp.command('Emulation.clearDeviceMetricsOverride');
  }
}

async function runPrivateDuelClientSmoke(cdp) {
  await cdp.command('Page.navigate', {
    url: baseUrl + '/?map=duel-yard&mode=duel-1v1&ci-smoke=1'
  });
  const boot = await waitForValue(cdp,
    '(() => { const r=window.__zeroHour; const mode=document.getElementById("session-mode"); const objective=document.getElementById("objective-panel"); return r && { ready:r.ready, scene:r.environmentVersion, loaded:r.assetLoaded, mode:mode?.value, objectiveHidden:objective?.classList.contains("hidden"), trainingTargetsHidden:getComputedStyle(document.getElementById("targets-left")).display==="none", trainingScoreHidden:getComputedStyle(document.querySelector(".score-panel")).display==="none", missionLabel:document.querySelector(".mission-label")?.textContent, objectivePrompt:document.querySelector(".objective")?.firstChild?.textContent?.trim() }; })()',
    value => value && value.ready && value.scene === 'duel-yard' &&
      value.loaded && value.mode === 'duel-1v1' && value.objectiveHidden &&
      value.trainingTargetsHidden && value.trainingScoreHidden &&
      value.missionLabel?.includes('PRIVATE DUEL') &&
      value.objectivePrompt?.startsWith('Eliminate your opponent'),
    'Private duel host browser boot and selected mode'
  );

  await waitForValue(cdp,
    '(() => { const r=window.__zeroHour; return r ? { ready:r.ready, frames:r.renderFrames || 0 } : null; })()',
    value => value && value.ready && value.frames >= 10,
    'Duel Yard rendered frame evidence'
  );
  await cdp.command('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
  });
  const duelCapture = await cdp.command('Page.captureScreenshot', {
    format: 'png', fromSurface: true, captureBeyondViewport: false
  });
  if (!duelCapture.result?.data) throw new Error('Duel Yard preview capture returned no PNG data');
  const outputDirectory = process.env.RUNNER_TEMP || tmpdir();
  await mkdir(outputDirectory, { recursive: true });
  const duelPreviewPath = path.join(outputDirectory, 'zero-hour-duel-yard-preview.png');
  await writeFile(duelPreviewPath, Buffer.from(duelCapture.result.data, 'base64'));

  let peerTarget = null;
  let peerCdp = null;
  try {
    await evaluate(cdp, "document.getElementById('create-session-button').click()");
    const created = await waitForValue(cdp,
      '(() => { const n=window.__zeroHour?.network; return n?.connected ? { sessionId:n.sessionId, playerId:n.playerId } : null; })()',
      value => value && /^[A-F0-9]{12}$/.test(value.sessionId || '') &&
        /^[a-f0-9]{16}$/.test(value.playerId || ''),
      'Private duel host session creation'
    );

    // Use a second rendered Chromium page, not a raw WebSocket protocol peer.
    peerTarget = await createPageTarget('about:blank');
    peerCdp = await connectCdp(peerTarget.webSocketDebuggerUrl);
    await peerCdp.command('Runtime.enable');
    await peerCdp.command('Page.enable');
    await peerCdp.command('Page.navigate', {
      url: baseUrl + '/?map=duel-yard&mode=duel-1v1&ci-smoke=1'
    });
    await waitForValue(peerCdp,
      '(() => { const r=window.__zeroHour; return r && { ready:r.ready, scene:r.environmentVersion, loaded:r.assetLoaded, mode:document.getElementById("session-mode")?.value }; })()',
      value => value && value.ready && value.scene === 'duel-yard' &&
        value.loaded && value.mode === 'duel-1v1',
      'Private duel second browser boot'
    );

    await evaluate(peerCdp,
      '(() => { const field=document.getElementById("session-code"); if(!field) throw new Error("session code field missing"); field.value=' +
      JSON.stringify(created.sessionId) +
      '; document.getElementById("join-session-button").click(); return true; })()'
    );

    const liveExpression = '(() => { const n=window.__zeroHour?.network; return n && { connected:n.connected, sessionId:n.sessionId, remote:n.remotePlayerCount, ready:n.duelReady, readyCount:n.duelReadyCount, countdownReadyCount:n.duelCountdownReadyCount, countdownStartAt:n.duelCountdownStartAt, countdownRound:n.duelCountdownRound, round:n.round, status:document.getElementById("round-status")?.textContent, score:document.getElementById("round-score")?.textContent }; })()';
    const waitingPredicate = value => value && value.connected &&
      value.sessionId === created.sessionId && value.remote === 1 &&
      value.round?.phase === 'waiting' && value.readyCount === 0 &&
      value.status === 'BOTH PLAYERS · READY UP' &&
      value.score === 'ALPHA 0  —  0 BRAVO';
    const [hostWaiting, peerWaiting] = await Promise.all([
      waitForValue(cdp, liveExpression, waitingPredicate,
        'Private duel host sees both clients waiting for explicit ready'),
      waitForValue(peerCdp, liveExpression, waitingPredicate,
        'Independent duel browser sees both clients waiting for explicit ready')
    ]);

    await evaluate(cdp, "document.getElementById('start-button').click()");
    const hostOneReady = await waitForValue(cdp, liveExpression,
      value => value && value.connected && value.remote === 1 &&
        value.ready && value.readyCount === 1 && value.round?.phase === 'waiting' &&
        value.status === '1/2 READY · WAITING',
      'Host ready is recorded while the peer remains unready');

    await evaluate(cdp,
      'document.getElementById("game-canvas").dispatchEvent(new MouseEvent("mousedown",{button:0,bubbles:true}))'
    );
    await sleep(320);
    const protectedPeerHealth = await evaluate(peerCdp, 'window.__zeroHour.network.health');
    if (protectedPeerHealth !== 100) {
      throw new Error('An unready duel player took damage before both clients readied: ' + protectedPeerHealth);
    }

    await evaluate(peerCdp, "document.getElementById('start-button').click()");
    const countdownPredicate = value => {
      if (!value || !value.connected || value.sessionId !== created.sessionId ||
          value.remote !== 1 || !value.ready || value.readyCount !== 2 ||
          value.countdownRound !== 1 || !Number.isFinite(value.countdownStartAt) ||
          value.round?.number !== 1 ||
          value.score !== 'ALPHA 0  —  0 BRAVO') return false;
      if (value.round.phase === 'countdown') {
        return value.round.startsAt === value.countdownStartAt &&
          value.countdownReadyCount === 2 &&
          /^ROUND 1 · STARTING IN [1-3]$/.test(value.status);
      }
      return value.round.phase === 'live' && value.status === 'ROUND 1 · LIVE';
    };
    const [hostCountdown, peerCountdown] = await Promise.all([
      waitForValue(cdp, liveExpression, countdownPredicate,
        'Private duel host records the armed server countdown deadline'),
      waitForValue(peerCdp, liveExpression, countdownPredicate,
        'Independent duel browser records the same armed server countdown deadline')
    ]);
    if (hostCountdown.countdownStartAt !== peerCountdown.countdownStartAt) {
      throw new Error('Duel clients did not receive one shared server start deadline: ' +
        JSON.stringify({ host: hostCountdown, peer: peerCountdown }));
    }

    const livePredicate = value => value && value.connected &&
      value.sessionId === created.sessionId && value.remote === 1 &&
      value.ready && value.readyCount === 2 &&
      value.round?.phase === 'live' && value.round.number === 1 &&
      value.status === 'ROUND 1 · LIVE' &&
      value.score === 'ALPHA 0  —  0 BRAVO';
    const [hostLive, peerLive] = await Promise.all([
      waitForValue(cdp, liveExpression, livePredicate,
        'Private duel host enters live play at the authoritative deadline'),
      waitForValue(peerCdp, liveExpression, livePredicate,
        'Independent duel browser enters live play at the same deadline')
    ]);

    const [hostYaw, peerYaw] = await Promise.all([
      evaluate(cdp, 'window.__zeroHour.network.inputYawForTest()'),
      evaluate(peerCdp, 'window.__zeroHour.network.inputYawForTest()')
    ]);
    const angularError = (actual, expected) =>
      Math.abs(Math.atan2(Math.sin(actual - expected), Math.cos(actual - expected)));
    if (!Number.isFinite(hostYaw) || !Number.isFinite(peerYaw) ||
        angularError(hostYaw, Math.PI) > 0.02 ||
        angularError(peerYaw, 0) > 0.02) {
      throw new Error('Clients did not adopt their server-assigned opposing spawn yaw: ' +
        JSON.stringify({ hostYaw, peerYaw }));
    }

    await sleep(300);

    async function fireFrom(client, label) {
      const state = await evaluate(client,
        '(() => { if(!document.body.classList.contains("playing")) document.getElementById("resume-button")?.click(); const canvas=document.getElementById("game-canvas"); if(!canvas) throw new Error("game canvas missing"); canvas.dispatchEvent(new MouseEvent("mousedown",{button:0,bubbles:true})); return { playing:document.body.classList.contains("playing"), status:document.getElementById("network-status")?.textContent }; })()'
      );
      if (!state?.playing) throw new Error(label + ' could not enter the live match before firing: ' + JSON.stringify(state));
    }

    await fireFrom(cdp, 'Alpha');
    const firstHit = await waitForValue(peerCdp,
      'window.__zeroHour.network.health',
      value => value === 66,
      'Alpha shot damages the opposing browser client'
    );

    await sleep(320);
    await fireFrom(peerCdp, 'Bravo');
    const returnHit = await waitForValue(cdp,
      'window.__zeroHour.network.health',
      value => value === 66,
      'Bravo return shot uses the opposing spawn direction and damages Alpha'
    );

    await sleep(320);
    await fireFrom(cdp, 'Alpha');
    const secondHit = await waitForValue(peerCdp,
      'window.__zeroHour.network.health',
      value => value === 32,
      'Second Alpha hit is applied by the authoritative server'
    );

    await sleep(320);
    await fireFrom(cdp, 'Alpha');
    const eliminated = await waitForValue(peerCdp,
      'window.__zeroHour.network.health',
      value => value === 0,
      'Third Alpha hit eliminates Bravo'
    );
    const result = await waitForValue(cdp,
      '(() => { const n=window.__zeroHour?.network; return n && { remote:n.remotePlayerCount, round:n.round, status:document.getElementById("round-status")?.textContent, score:document.getElementById("round-score")?.textContent }; })()',
      value => value && value.remote === 1 &&
        value.round?.phase === 'intermission' &&
        value.round.scoreAlpha === 1 && value.round.scoreBravo === 0 &&
        value.round.roundWinner === 'alpha' &&
        value.status === 'ROUND 1 · ALPHA WON' &&
        value.score === 'ALPHA 1  —  0 BRAVO',
      'Server-authoritative duel elimination and round result'
    );
    process.stdout.write('Private duel two-browser gameplay smoke passed: ' +
      JSON.stringify({
        mode: boot.mode,
        scene: boot.scene,
        previewPath: duelPreviewPath,
        sessionId: created.sessionId,
        hostRemotePlayers: hostLive.remote,
        peerRemotePlayers: peerLive.remote,
        hostReadyCountBeforePeerReady: hostOneReady.readyCount,
        peerHealthWhileUnready: protectedPeerHealth,
        countdownReadyCount: hostCountdown.countdownReadyCount,
        sharedStartAt: hostCountdown.countdownStartAt,
        peerSharedStartAt: peerCountdown.countdownStartAt,
        hostPhaseWhenObserved: hostCountdown.round.phase,
        peerPhaseWhenObserved: peerCountdown.round.phase,
        hostSpawnYaw: hostYaw,
        peerSpawnYaw: peerYaw,
        peerHealthAfterAlphaHit: firstHit,
        hostHealthAfterBravoReturn: returnHit,
        peerHealthAfterSecondHit: secondHit,
        peerHealthAfterElimination: eliminated,
        roundResult: result.round,
        resultStatus: result.status
      }) + '\\n'
    );
  } finally {
    if (peerCdp) {
      try { await evaluate(peerCdp, "document.getElementById('leave-session-button')?.click()"); } catch {}
      peerCdp.close();
    }
    if (peerTarget?.id) {
      try { await fetch(endpoint + '/json/close/' + encodeURIComponent(peerTarget.id)); } catch {}
    }
    try { await evaluate(cdp, "document.getElementById('leave-session-button')?.click()"); } catch {}
    await sleep(100);
  }
}

async function captureProductionScene(cdp, sceneName, outputPath, mapId = null) {
  const mapQuery = mapId ? '&map=' + encodeURIComponent(mapId) : '';
  const url = baseUrl + '/?scene=' + sceneName + mapQuery + '&autostart=1&capture=1&scale=2';
  await cdp.command('Page.navigate', { url });

  const readyExpression = '(' + function () {
    const runtime = window.__zeroHour;
    if (window.__zeroHourBootError) return { bootError: window.__zeroHourBootError };
    if (!runtime) return null;
    return {
      ready: runtime.ready === true,
      frames: runtime.renderFrames || 0,
      assetLoaded: runtime.assetLoaded === true,
      scene: runtime.environmentVersion || null
    };
  }.toString() + ')()';

  let ready = null;
  const deadline = Date.now() + 22_000;
  while (Date.now() < deadline) {
    ready = await evaluate(cdp, readyExpression);
    if (ready && ready.bootError) throw new Error(sceneName + ' boot failed: ' + ready.bootError);
    if (ready && ready.ready && ready.assetLoaded && ready.frames >= 8) break;
    await sleep(100);
  }
  if (!ready || !ready.ready || !ready.assetLoaded || ready.frames < 8) {
    throw new Error(sceneName + ' production page did not reach render readiness: ' + JSON.stringify(ready));
  }

  const diagnosticsExpression = '(' + function () {
    const runtime = window.__zeroHour;
    const canvas = document.getElementById('game-canvas');
    const gl = canvas && canvas.getContext('webgl');
    if (!runtime || !runtime.engine || !runtime.scene || !gl) {
      return { ok: false, reason: 'Babylon runtime or WebGL canvas missing' };
    }

    runtime.engine.resize();
    for (let frame = 0; frame < 3; frame++) runtime.scene.render();
    gl.finish();

    const background = [9, 13, 14];
    let visibleGeometrySamples = 0;
    for (let row = 1; row <= 9; row++) {
      for (let column = 1; column <= 11; column++) {
        const pixel = new Uint8Array(4);
        const x = Math.min(canvas.width - 1, Math.floor(canvas.width * column / 12));
        const y = Math.min(canvas.height - 1, Math.floor(canvas.height * row / 10));
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const difference = Math.abs(pixel[0] - background[0]) +
          Math.abs(pixel[1] - background[1]) +
          Math.abs(pixel[2] - background[2]);
        if (pixel[3] > 0 && difference > 24) visibleGeometrySamples++;
      }
    }

    const drawCalls = runtime.sceneInstrumentation
      ? runtime.sceneInstrumentation.drawCallsCounter.current
      : 0;
    const activeMeshes = runtime.scene.getActiveMeshes().length;
    return {
      ok: runtime.assetLoaded === true &&
        runtime.environmentMeshCount >= 6 &&
        (runtime.environmentVersion !== 'kestrel' || runtime.environmentTextureMapCount === 8) &&
        drawCalls > 0 &&
        activeMeshes > 0 &&
        visibleGeometrySamples >= 8 &&
        gl.getError() === gl.NO_ERROR,
      scene: runtime.environmentVersion,
      graphicsCapabilities: runtime.graphicsCapabilities || null,
      arcPulsePlaceholderVisible: Boolean(
        runtime.scene.getTransformNodeByName('arc-pulse-emitter-root')?.isEnabled()
      ),
      canvas: [canvas.width, canvas.height],
      renderScale: runtime.renderScale,
      textureMapCount: runtime.environmentTextureMapCount,
      cameraPosition: [runtime.camera.position.x, runtime.camera.position.y, runtime.camera.position.z],
      cameraRotation: [runtime.camera.rotation.x, runtime.camera.rotation.y, runtime.camera.rotation.z],
      cameraForward: runtime.camera.getDirection(BABYLON.Axis.Z).asArray(),
      meshBounds: runtime.scene.meshes
        .filter(mesh => mesh && mesh.getTotalVertices && mesh.getTotalVertices() > 0)
        .map(mesh => {
          mesh.computeWorldMatrix(true);
          const bounds = mesh.getBoundingInfo().boundingBox;
          return {
            name: mesh.name,
            min: bounds.minimumWorld.asArray(),
            max: bounds.maximumWorld.asArray()
          };
        }),
      drawCalls,
      activeMeshes,
      visibleGeometrySamples
    };
  }.toString() + ')()';

  const diagnostics = await evaluate(cdp, diagnosticsExpression);
  if (!diagnostics || diagnostics.ok !== true || diagnostics.scene !== sceneName) {
    throw new Error(sceneName + ' production render failed visibility gate: ' + JSON.stringify(diagnostics));
  }
  if (['kestrel', 'duel-yard'].includes(sceneName) && diagnostics.arcPulsePlaceholderVisible) {
    throw new Error(sceneName + ' must not display the Arc Pulse development placeholder in a competitive map.');
  }
  if (sceneName === 'kestrel' && (
    !Array.isArray(diagnostics.cameraForward) || diagnostics.cameraForward[0] > -0.8
  )) {
    throw new Error('Kestrel capture camera is not facing across the playable map: ' + JSON.stringify(diagnostics));
  }

  const captured = await cdp.command('Page.captureScreenshot', {
    format: 'png', fromSurface: true, captureBeyondViewport: false
  }, 15_000);
  if (!captured.result?.data) throw new Error(sceneName + ' screenshot capture returned no PNG data');
  await writeFile(outputPath, Buffer.from(captured.result.data, 'base64'));
  process.stdout.write(
    'Production visual capture ' + sceneName.toUpperCase() + ': ' +
    JSON.stringify(diagnostics) + ' -> ' + outputPath + '\n'
  );
}

const target = await findPageTarget();
const cdp = await connectCdp(target.webSocketDebuggerUrl);
try {
  await cdp.command('Runtime.enable');
  await cdp.command('Page.enable');
  const smokeExpression = '(' + function () {
    const output = document.getElementById('browser-smoke-result');
    return {
      state: document.documentElement.getAttribute('data-browser-smoke'),
      output: output ? output.textContent : 'browser smoke output element missing',
      url: location.href,
      readyState: document.readyState
    };
  }.toString() + ')()';

  let latest = null;
  const smokeDeadline = Date.now() + maxWaitMs;
  while (Date.now() < smokeDeadline) {
    latest = await evaluate(cdp, smokeExpression);
    if (latest && (latest.state === 'passed' || latest.state === 'failed')) break;
    await sleep(200);
  }
  if (!latest || latest.state !== 'passed') {
    throw new Error('ZERO HOUR browser smoke failed or timed out: ' + JSON.stringify(latest));
  }
  process.stdout.write('ZERO HOUR browser smoke passed: ' + latest.output + '\n');

  await runMobileClientSmoke(cdp);
  await cdp.command('Emulation.setDeviceMetricsOverride', {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false
  });
  await runPrivateDuelClientSmoke(cdp);
  await runGraphicsCompatibilitySmoke();
  const outputDirectory = process.env.RUNNER_TEMP || tmpdir();
  await mkdir(outputDirectory, { recursive: true });
  await captureProductionScene(cdp, 'm08', path.join(outputDirectory, 'zero-hour-m0.8-baseline.png'));
  await captureProductionScene(cdp, 'm09', path.join(outputDirectory, 'zero-hour-m0.9-preview.png'));
  await captureProductionScene(
    cdp, 'kestrel', path.join(outputDirectory, 'zero-hour-kestrel-preview.png'), 'kestrel-lock'
  );
} finally {
  cdp.close();
}
