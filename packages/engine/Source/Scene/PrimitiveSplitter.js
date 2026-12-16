import FragmentShaderPipeline from "./FragmentShaderPipeline.js";
import FragmentShaderSplitStage from "./FragmentShaderSplitStage.js";

/**
 * Shared fragment pipeline for non-draped lines and polygons. Only the
 * stages are shared. Each appearance or draw command binds its own owner.
 *
 * @private
 */
const PrimitiveSplitter = new FragmentShaderPipeline([
  FragmentShaderSplitStage,
]);

export default PrimitiveSplitter;
