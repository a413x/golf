/** Вектор в мировых координатах. Кортеж, а не THREE.Vector3: core не зависит от three. */
export type Vec3 = readonly [x: number, y: number, z: number]

/** Клетка сетки уровня: [x, z]. Мировая позиция = cell * TILE_SIZE. */
export type Cell = readonly [x: number, z: number]

/** Поворот тайла или элемента вокруг вертикальной оси, в градусах. */
export type Rotation = 0 | 90 | 180 | 270
