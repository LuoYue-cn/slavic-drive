// Maps the bare 'three' specifier to the vendored copy, mirroring the browser importmap.
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return { url: new URL('../js/three.module.js', import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
}
