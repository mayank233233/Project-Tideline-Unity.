import test from 'node:test';
import assert from 'node:assert/strict';
import { createPulseEmitter } from '../public/js/pulse-emitter.js';

class FakeTransformNode {
  constructor(name) { this.name=name; this.children=[]; this.enabled=true; this.position={set(){}}; this.rotation={set(){}}; this.scaling={set(x,y,z){this.x=x;this.y=y;this.z=z;}}; }
  setEnabled(value) { this.enabled=Boolean(value); }
  dispose() { this.disposed=true; }
}
class FakeMaterial {
  constructor(name) { this.name=name; this.emissiveColor={set(){}}; }
  dispose() { this.disposed=true; }
}
class FakeMeshBuilder {
  static calls=[];
  static make(kind,name,options) {
    const mesh={kind,name,options,parent:null,position:{set(){}},rotation:{x:0,y:0,z:0,set(){}},material:null,isPickable:true};
    this.calls.push(mesh); return mesh;
  }
  static CreateBox(name,options) { return this.make('box',name,options); }
  static CreateTorus(name,options) { return this.make('torus',name,options); }
  static CreateSphere(name,options) { return this.make('sphere',name,options); }
}
class FakeColor3 {
  constructor(r,g,b){this.r=r;this.g=g;this.b=b;}
  set(r,g,b){this.r=r;this.g=g;this.b=b;}
}
const fakeBabylon={
  TransformNode:FakeTransformNode, StandardMaterial:FakeMaterial, MeshBuilder:FakeMeshBuilder,
  Color3:FakeColor3
};

test('Arc Pulse view model starts hidden and contains only compact abstract geometry',()=>{
  FakeMeshBuilder.calls.length=0;
  const callbacks=[];
  const scene={onBeforeRenderObservable:{
    add(callback){callbacks.push(callback);return callback;},
    remove(callback){const i=callbacks.indexOf(callback);if(i>=0)callbacks.splice(i,1);}
  }};
  const camera={};
  const emitter=createPulseEmitter({BABYLON:fakeBabylon,scene,camera});
  assert.equal(emitter.root.parent,camera);
  assert.equal(emitter.root.enabled,false,'device must not show behind the start menu');
  assert.ok(emitter.root.scaling.x < 1,'view model is scaled down for the gameplay view');
  assert.equal(FakeMeshBuilder.calls.some(x=>x.kind==='torus'),true);
  assert.equal(FakeMeshBuilder.calls.some(x=>x.kind==='sphere'),true);
  assert.equal(FakeMeshBuilder.calls.some(x=>x.kind==='box'),true);
  assert.equal(FakeMeshBuilder.calls.some(x=>x.kind==='lines'),false,'no long screen-spanning line cage');
  assert.equal(FakeMeshBuilder.calls.length,3,'view model stays within a three-mesh budget');
  const ring=FakeMeshBuilder.calls.find(x=>x.name==='arc-pulse-focus-ring');
  const core=FakeMeshBuilder.calls.find(x=>x.name==='arc-pulse-energy-core');
  assert.equal(ring.options.diameter,0.27);
  assert.equal(ring.rotation.x,Math.PI/2,'focus ring faces the first-person camera');
  assert.ok(ring.position.z < 0,'focus ring is on the camera-facing side of the housing');
  assert.equal(core.options.diameter,0.085);
  assert.ok(core.position.z < -0.20,'energy core sits in front of the housing');
  emitter.setVisible(true); assert.equal(emitter.root.enabled,true);
  emitter.setVisible(false); assert.equal(emitter.root.enabled,false);
  emitter.discharge(); callbacks[0]();
  emitter.dispose();
  assert.equal(callbacks.length,0);
  assert.equal(emitter.root.disposed,true);
});
