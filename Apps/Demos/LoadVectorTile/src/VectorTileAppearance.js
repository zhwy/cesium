import PrimitiveSplitter from "../../../../packages/engine/Source/Scene/PrimitiveSplitter.js";

const states = new WeakMap();

/** 同一 packed 批次可能共用外观。只安装一次，始终从原方法组装材质和宏。 */
export default function applyAppearanceSplit(appearance, splitDirection) {
  let state = states.get(appearance);
  if (state) {
    state.splitDirection = splitDirection;
    return;
  }

  state = { splitDirection };
  const uniforms = appearance.uniforms ?? {};
  const readers = Object.create(uniforms);
  PrimitiveSplitter.bind(state, readers, appearance.material?._uniforms);
  // Primitive 会将外观的数值转为读取函数，不能直接传入 uniformMap。
  for (const name of Object.keys(readers)) {
    Object.defineProperty(uniforms, name, {
      enumerable: true,
      get: readers[name],
    });
  }
  appearance.uniforms = uniforms;
  const original = appearance.getFragmentShaderSource;
  appearance.getFragmentShaderSource = function () {
    return PrimitiveSplitter.compose(original.call(this));
  };
  states.set(appearance, state);
}
