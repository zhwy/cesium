import { DeveloperError } from "@cesium/core";
import ShaderSource from "../Renderer/ShaderSource.js";

/**
 * Internal ordered fragment stages. Each stage has an id, optional GLSL
 * declarations, beforeMain and afterMain statements, and uniform readers
 * keyed by GLSL name. Readers receive the owner of the current draw.
 * @private
 */
class FragmentShaderPipeline {
  constructor(stages) {
    const ids = new Set();
    this._readers = new Map();
    for (const stage of stages) {
      if (ids.has(stage.id)) {
        throw new DeveloperError(`Duplicate fragment stage: ${stage.id}`);
      }
      ids.add(stage.id);
      for (const [name, read] of Object.entries(stage.uniforms ?? {})) {
        if (this._readers.has(name)) {
          throw new DeveloperError(`Duplicate uniform: ${name}`);
        }
        this._readers.set(name, read);
      }
    }
    this._stages = stages.slice();
  }

  compose(source) {
    const stages = this._stages;
    if (stages.length === 0) {
      return source;
    }
    return [
      ShaderSource.replaceMain(source, "czm_pipeline_main"),
      ...stages.map((stage) => stage.declarations),
      "void main() {",
      ...stages.map((stage) => stage.beforeMain),
      "    czm_pipeline_main();",
      ...stages.map((stage) => stage.afterMain),
      "}",
      "",
    ].join("\n");
  }

  // Validate all names before installing any bindings.
  bind(owner, uniformMap, materialUniforms) {
    for (const name of this._readers.keys()) {
      if (
        name in uniformMap ||
        (materialUniforms && name in materialUniforms)
      ) {
        throw new DeveloperError(`Uniform already bound: ${name}`);
      }
    }
    for (const [name, read] of this._readers) {
      uniformMap[name] = () => read(owner);
    }
  }
}

export default FragmentShaderPipeline;
