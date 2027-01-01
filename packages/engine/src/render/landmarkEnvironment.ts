import * as THREE from 'three/webgpu';

let environment: THREE.DataTexture | undefined;

/** A small HDR sky and bounce cards shared by reflective props in the Camp and world. */
export function getLandmarkEnvironment(): THREE.DataTexture {
  if (environment) return environment;
  const width = 128;
  const height = 64;
  const pixels = new Uint16Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const elevation = ((y + 0.5) / height - 0.5) * Math.PI;
    const sky = Math.max(0, Math.sin(elevation));
    for (let x = 0; x < width; x++) {
      const azimuth = (x + 0.5) / width * Math.PI * 2;
      const key = Math.exp(-28 * (1 - Math.cos(azimuth - 1.6)) - 45 * (elevation - 0.52) ** 2);
      const fill = Math.exp(-5 * (1 - Math.cos(azimuth - 4.8)) - 9 * (elevation - 0.26) ** 2);
      const i = (y * width + x) * 4;
      pixels[i] = THREE.DataUtils.toHalfFloat(0.07 + 0.14 * sky + 4.6 * key + 0.08 * fill);
      pixels[i + 1] = THREE.DataUtils.toHalfFloat(0.08 + 0.24 * sky + 3.7 * key + 0.24 * fill);
      pixels[i + 2] = THREE.DataUtils.toHalfFloat(0.09 + 0.42 * sky + 2.6 * key + 0.51 * fill);
      pixels[i + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  environment = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  environment.name = 'landmark-hdr-environment';
  environment.mapping = THREE.EquirectangularReflectionMapping;
  environment.minFilter = environment.magFilter = THREE.LinearFilter;
  environment.needsUpdate = true;
  return environment;
}
