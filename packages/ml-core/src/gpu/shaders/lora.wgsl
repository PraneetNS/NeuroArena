// lora.wgsl - Low-rank adaptation on top of the full backward pass.
// The model's weights are always base + scale * A B. Gradients of the full matrix G are computed as
// usual; only their projections onto A (G B^T) and B (A^T G) are kept, so the base never changes.

struct LoraUniforms {
  weight: u32,   // offset of the matrix in base, params and grads
  rows: u32,
  cols: u32,
  rank: u32,
  a: u32,        // offset of A [rows, rank] in the adapter
  b: u32,        // offset of B [rank, cols] in the adapter
  scale: f32,
  pad: u32,
};

@group(0) @binding(0) var<uniform> u: LoraUniforms;
@group(0) @binding(1) var<storage, read> adapter: array<f32>;
@group(0) @binding(2) var<storage, read> source: array<f32>;             // full grads, or the frozen base when merging
@group(0) @binding(3) var<storage, read_write> result: array<f32>;       // adapter grads, or the model's weights

@compute @workgroup_size(64)
fn project_a(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u.rows * u.rank) { return; }
  let i = id.x / u.rank;
  let k = id.x % u.rank;
  var sum = 0.0;
  for (var j = 0u; j < u.cols; j++) { sum += source[u.weight + i * u.cols + j] * adapter[u.b + k * u.cols + j]; }
  result[u.a + id.x] = sum * u.scale;
}

@compute @workgroup_size(64)
fn project_b(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u.rank * u.cols) { return; }
  let k = id.x / u.cols;
  let j = id.x % u.cols;
  var sum = 0.0;
  for (var i = 0u; i < u.rows; i++) { sum += adapter[u.a + i * u.rank + k] * source[u.weight + i * u.cols + j]; }
  result[u.b + id.x] = sum * u.scale;
}

@compute @workgroup_size(64)
fn merge(@builtin(global_invocation_id) id: vec3<u32>) {
  if (id.x >= u.rows * u.cols) { return; }
  let i = id.x / u.cols;
  let j = id.x % u.cols;
  var sum = 0.0;
  for (var k = 0u; k < u.rank; k++) { sum += adapter[u.a + i * u.rank + k] * adapter[u.b + k * u.cols + j]; }
  result[u.weight + id.x] = source[u.weight + id.x] + sum * u.scale;
}
