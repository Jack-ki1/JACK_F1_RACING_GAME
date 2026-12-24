import * as THREE from 'three';

interface PooledInstancedEntry {
  mesh: THREE.InstancedMesh;
  capacity: number;
  material: THREE.Material;
  geometry: THREE.BufferGeometry;
}

/**
 * Reusable GPU & CPU Object Pool for Track Assets across circuit builds/switches.
 * Prevents WebGL buffer/material churn and Matrix4 heap allocation spikes on mobile devices.
 */
export class TrackAssetPool {
  private geometries = new Map<string, THREE.BufferGeometry>();
  private materials = new Map<string, THREE.Material>();
  private instancedMeshes = new Map<string, PooledInstancedEntry>();
  private matrixScratches = new Map<string, { list: THREE.Matrix4[]; count: number }>();
  private startLightMaterials: THREE.MeshStandardMaterial[] | null = null;
  private activeAttachedMeshes: THREE.InstancedMesh[] = [];
  public readonly shaderTimeUniform = { value: 0 };
  public readonly shaderSunDirUniform = { value: new THREE.Vector3(0.5, 0.7, 0.5).normalize() };
  public readonly shaderSunColorUniform = { value: new THREE.Color(0xfff4dc) };
  public readonly shaderNightUniform = { value: 0 };

  public getGeometry<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
    const existing = this.geometries.get(key);
    if (existing) return existing as T;
    const created = factory();
    this.geometries.set(key, created);
    return created;
  }

  public getMaterial<T extends THREE.Material>(key: string, factory: () => T): T {
    const existing = this.materials.get(key);
    if (existing) return existing as T;
    const created = factory();
    this.materials.set(key, created);
    return created;
  }

  public getStartLightMaterials(): THREE.MeshStandardMaterial[] {
    if (!this.startLightMaterials) {
      this.startLightMaterials = [];
      for (let i = 0; i < 5; i++) {
        this.startLightMaterials.push(
          new THREE.MeshStandardMaterial({
            color: 0x261010,
            emissive: 0xff1e1e,
            emissiveIntensity: 0.0,
            roughness: 0.3,
          })
        );
      }
    } else {
      for (let i = 0; i < this.startLightMaterials.length; i++) {
        this.startLightMaterials[i].emissiveIntensity = 0.0;
      }
    }
    return this.startLightMaterials;
  }

  /**
   * Acquires a reusable scratch list of pooled Matrix4 objects and appends via `.copy()`
   * to avoid hundreds of `.clone()` allocations during track builds.
   */
  public resetMatrixScratch(key: string): void {
    const entry = this.matrixScratches.get(key);
    if (entry) {
      entry.count = 0;
    } else {
      this.matrixScratches.set(key, { list: [], count: 0 });
    }
  }

  public pushMatrixScratch(key: string, mat: THREE.Matrix4): void {
    let entry = this.matrixScratches.get(key);
    if (!entry) {
      entry = { list: [], count: 0 };
      this.matrixScratches.set(key, entry);
    }
    if (entry.count >= entry.list.length) {
      entry.list.push(new THREE.Matrix4().copy(mat));
    } else {
      entry.list[entry.count].copy(mat);
    }
    entry.count++;
  }

  public getMatrixScratch(key: string): { list: THREE.Matrix4[]; count: number } {
    return this.matrixScratches.get(key) ?? { list: [], count: 0 };
  }

  /**
   * Acquires a pooled InstancedMesh sized to at least `activeCount`, preserving
   * underlying GPU buffers when switching circuits cleanly.
   */
  public acquireInstancedMesh(
    key: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    activeCount: number,
    withColors = false
  ): THREE.InstancedMesh {
    const existing = this.instancedMeshes.get(key);
    if (
      existing &&
      existing.capacity >= activeCount &&
      existing.geometry === geometry &&
      existing.material === material &&
      (!withColors || existing.mesh.instanceColor !== null)
    ) {
      const mesh = existing.mesh;
      if (mesh.parent) mesh.parent.remove(mesh);
      mesh.count = activeCount;
      mesh.visible = activeCount > 0;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.activeAttachedMeshes.push(mesh);
      return mesh;
    }

    if (existing) {
      if (existing.mesh.parent) existing.mesh.parent.remove(existing.mesh);
      existing.mesh.dispose();
    }

    const capacity = Math.max(activeCount, existing ? Math.ceil(existing.capacity * 1.25) : activeCount);
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.count = activeCount;
    mesh.visible = activeCount > 0;
    if (withColors && !mesh.instanceColor) {
      // Pre-allocate instanceColor buffer across full capacity
      const c = new THREE.Color(0xffffff);
      for (let i = 0; i < capacity; i++) {
        mesh.setColorAt(i, c);
      }
    }
    this.instancedMeshes.set(key, { mesh, capacity, material, geometry });
    this.activeAttachedMeshes.push(mesh);
    return mesh;
  }

  /**
   * Detaches currently active pooled InstancedMeshes from the outgoing circuit scene
   * while retaining all geometries, materials, and GPU instance buffers in the pool.
   */
  public releaseActiveAssets(): void {
    for (let i = 0; i < this.activeAttachedMeshes.length; i++) {
      const m = this.activeAttachedMeshes[i];
      if (m.parent) m.parent.remove(m);
      m.count = 0;
      m.visible = false;
    }
    this.activeAttachedMeshes.length = 0;
    for (const scratch of this.matrixScratches.values()) {
      scratch.count = 0;
    }
  }

  public dispose(): void {
    this.releaseActiveAssets();
    for (const entry of this.instancedMeshes.values()) {
      entry.mesh.dispose();
    }
    this.instancedMeshes.clear();
    for (const g of this.geometries.values()) {
      g.dispose();
    }
    this.geometries.clear();
    for (const m of this.materials.values()) {
      m.dispose();
    }
    this.materials.clear();
    if (this.startLightMaterials) {
      for (let i = 0; i < this.startLightMaterials.length; i++) {
        this.startLightMaterials[i].dispose();
      }
      this.startLightMaterials = null;
    }
    this.matrixScratches.clear();
  }
}
