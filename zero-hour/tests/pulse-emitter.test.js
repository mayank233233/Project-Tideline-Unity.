import test from 'node:test';
import assert from 'node:assert/strict';
import { createPulseEmitter } from '../public/js/pulse-emitter.js';

class FakeTransformNode {
  constructor(name) { this.name=name; this.children=[]; this.enabled=true; this.position={set(){}}; this.rotation={set(){}}; this.scaling={set(){}}; }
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
    const mesh={kind,name,options,parent:null,position:{set(){}},material:null,isPickable:true};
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
  assert.equal(FakeMeshBuilder.calls.some(x=>x.kind==='torus'),true);
  assert.equal(FakeMeshBuilder.calls.some(x=>x.kind==='sphere'),true);
  assert.equal(FakeMeshBuilder.calls.some(x=>x.kind==='box'),true);
  assert.equal(FakeMeshBuilder.calls.some(x=>x.kind==='lines'),false,'no long screen-spanning line cage');
  const ring=FakeMeshBuilder.calls.find(x=>x.name==='arc-pulse-focus-ring');
  const core=FakeMeshBuilder.calls.find(x=>x.name==='arc-pulse-energy-core');
  assert.equal(ring.options.diameter,0.27);
  assert.equal(core.options.diameter,0.085);
  emitter.setVisible(true); assert.equal(emitter.root.enabled,true);
  emitter.setVisible(false); assert.equal(emitter.root.enabled,false);
  emitter.discharge(); callbacks[0]();
  emitter.dispose();
  assert.equal(callbacks.length,0);
  assert.equal(emitter.root.disposed,true);
});
