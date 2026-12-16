import applyAppearanceSplit from "../src/VectorTileAppearance.js";
import PolylineColorAppearance from "../../../../packages/engine/Source/Scene/PolylineColorAppearance.js";
import PerInstanceColorAppearance from "../../../../packages/engine/Source/Scene/PerInstanceColorAppearance.js";
import BufferPolygonCollection from "../../../../packages/engine/Source/Scene/BufferPolygonCollection.js";
import BufferPolylineCollection from "../../../../packages/engine/Source/Scene/BufferPolylineCollection.js";
import Splitter from "../../../../packages/engine/Source/Scene/Splitter.js";
import PrimitiveSplitter from "../../../../packages/engine/Source/Scene/PrimitiveSplitter.js";
import assert from "node:assert/strict";
import test from "node:test";
import FragmentShaderPipeline from "../../../../packages/engine/Source/Scene/FragmentShaderPipeline.js";

const original = "void main() { discard; }";

test("ordered fragment stages wrap once and preserve the original body", () => {
  assert.equal(new FragmentShaderPipeline([]).compose(original), original);
  const stages = ["a", "b"].map((id) => ({
    id,
    beforeMain: `before_${id}();`,
    afterMain: `after_${id}();`,
  }));
  const fs = new FragmentShaderPipeline(stages).compose(original);
  assert.match(
    fs,
    /discard;.*before_a.*before_b.*czm_pipeline_main\(\);.*after_a.*after_b/s,
  );
  assert.equal(fs.match(/czm_pipeline_main\(\);/g).length, 1);
});

test("conflicting stages and bindings fail without replacing uniforms", () => {
  const stage = { id: "a", uniforms: { x: () => 1, y: () => 2 } };
  assert.throws(() => new FragmentShaderPipeline([stage, stage]), /stage: a/);
  assert.throws(
    () => new FragmentShaderPipeline([stage, { ...stage, id: "b" }]),
    /uniform: x/,
  );
  const pipeline = new FragmentShaderPipeline([stage]);
  const target = { y: 3 };
  assert.throws(() => pipeline.bind({}, target), /bound: y/);
  assert.throws(() => pipeline.bind({}, {}, target), /bound: y/);
  assert.deepEqual(target, { y: 3 });
});

test("primitive clipping matches the original Splitter without nesting it", () => {
  const legacy = Splitter.modifyFragmentShader(original);
  const current = PrimitiveSplitter.compose(original);
  assert.match(legacy, /czm_splitter_main\(\);/);
  assert.doesNotMatch(current, /czm_splitter_main/);
  assert.equal(current.match(/czm_pipeline_main\(\);/g).length, 1);
  for (const fs of [legacy, current]) {
    assert.equal(fs.match(/uniform float czm_splitDirection/g).length, 1);
    assert.match(
      fs,
      /#ifndef SHADOW_MAP.*czm_splitDirection < 0\.0 && gl_FragCoord\.x > czm_splitPosition\) discard;.*czm_splitDirection > 0\.0 && gl_FragCoord\.x < czm_splitPosition\) discard;.*#endif/s,
    );
  }
});

test("point cloud and primitive split uniforms are independent", () => {
  const cloud = { splitDirection: -1 };
  const primitive = { splitDirection: 0 };
  const cloudMap = {};
  const primitiveMap = {};
  Splitter.addUniforms(cloud, cloudMap);
  PrimitiveSplitter.bind(primitive, primitiveMap);
  for (const side of [0, -1, 1, 0]) {
    primitive.splitDirection = side;
    assert.equal(primitiveMap.czm_splitDirection(), side);
    assert.equal(cloudMap.czm_splitDirection(), -1);
  }
  cloud.splitDirection = 1;
  assert.equal(cloudMap.czm_splitDirection(), 1);
  assert.equal(primitiveMap.czm_splitDirection(), 0);
});

for (const Collection of [BufferPolygonCollection, BufferPolylineCollection]) {
  test(`${Collection.name} keeps copied and rebound directions independent`, () => {
    const a = new Collection({ splitDirection: -1 });
    const b = Collection.fromCollection(a);
    assert.equal(b.splitDirection, -1);
    const maps = [{}, {}, {}];
    PrimitiveSplitter.bind(a, maps[0]);
    PrimitiveSplitter.bind(b, maps[1]);
    PrimitiveSplitter.bind(a, maps[2]);
    b.splitDirection = 1;
    a.splitDirection = 0;
    assert.deepEqual(
      maps.map((m) => m.czm_splitDirection()),
      [0, 1, 0],
    );
    a.destroy();
    b.destroy();
  });
}

test("appearance bindings are numeric, local, and installed once", () => {
  for (const Type of [PolylineColorAppearance, PerInstanceColorAppearance]) {
    const a = new Type({ flat: true });
    const b = new Type();
    const original = a.getFragmentShaderSource();
    a.uniforms = { other: 5 };
    applyAppearanceSplit(a, -1);
    const source = a.getFragmentShaderSource();
    assert.equal(source, PrimitiveSplitter.compose(original));
    applyAppearanceSplit(b, 1);
    applyAppearanceSplit(a, 0);
    assert.equal(a.getFragmentShaderSource(), source);
    assert.equal(a.uniforms.other, 5);
    assert.equal(a.uniforms.czm_splitDirection, 0);
    assert.equal(b.uniforms.czm_splitDirection, 1);
  }
});
