// The muscle map's artwork: an original front and back figure drawn for CoachMetric (no third-party art).
// Plain data so the map, the small detail figure, the thumbnails and the tests share one drawing.
//
// Coordinates are in a 240 × 520 box, centre line x = 120. Every path describes the figure's half on the
// viewer's right (x ≥ 120); the renderer draws it twice, once mirrored, so the left and right sides of a
// muscle are always one selectable group. `hit` marks small regions that get a wider invisible touch area.
import type { MuscleId } from './muscles.ts'

export type Region = { muscle: MuscleId; d: string; hit?: boolean }
export type FigureView = {
  silhouette: string[]      // body outline pieces (half), filled with the body tone
  centre: string[]          // pieces that sit on the centre line and are drawn once (head)
  regions: Region[]
  lines: string[]           // muscle definition strokes (half), not interactive
  centreLines: string[]     // definition strokes drawn once
  anchors: Partial<Record<MuscleId, [number, number]>> // where the selected label points (viewer's right side)
}

const HEAD = 'M120 8 C134 8 144 20 144 36 C144 50 140 60 132 66 C128 69 124 70 120 70 C116 70 112 69 108 66 C100 60 96 50 96 36 C96 20 106 8 120 8 Z'

// Shared outline: torso, arm and leg halves.
const TORSO = 'M120 66 L130 66 C131 74 133 80 138 86 C148 92 162 94 174 98 C186 102 194 112 196 128 C197 136 196 142 194 148 L172 152 C168 172 162 196 158 216 C158 230 162 246 168 262 C172 276 172 288 168 298 L120 304 Z'
const ARM = 'M172 104 C186 104 196 116 198 134 C200 152 202 170 202 186 C204 198 208 212 210 230 C212 248 212 264 210 280 L212 290 C216 300 216 312 210 318 C204 322 198 318 196 308 L194 286 C190 268 184 250 180 232 C176 216 174 202 172 188 C168 172 166 156 166 140 Z'
const LEG = 'M120 288 C132 286 152 280 168 262 C178 284 180 316 174 348 C170 364 166 376 166 388 C170 404 172 424 168 444 C164 462 160 478 156 492 L156 500 C160 506 160 512 150 514 L138 514 C134 508 134 500 136 492 C134 472 130 452 130 432 C130 412 132 398 132 388 C130 364 126 334 122 304 Z'

export const ANATOMY: Record<'front' | 'back', FigureView> = {
  front: {
    silhouette: [TORSO, ARM, LEG],
    centre: [HEAD],
    regions: [
      // Sternocleidomastoid
      { muscle: 'neck', hit: true, d: 'M123 68 C126 76 131 84 138 90 L133 93 C128 86 124 78 121 71 Z' },
      // Upper trapezius, visible above the collarbone
      { muscle: 'traps', hit: true, d: 'M133 80 C140 87 156 92 172 97 C160 99 148 98 139 94 C136 90 134 86 133 80 Z' },
      // Anterior and lateral deltoid
      { muscle: 'shoulders', d: 'M170 100 C184 100 196 112 198 132 C199 144 198 152 196 160 C190 152 182 140 172 130 C166 122 164 110 170 100 Z' },
      // Pectoralis major
      { muscle: 'chest', d: 'M122 97 C136 92 156 94 169 102 C174 114 176 126 172 140 C166 152 150 160 136 158 C127 157 122 152 122 144 Z' },
      // Biceps brachii
      { muscle: 'biceps', d: 'M176 146 C186 150 197 162 199 178 C200 190 199 198 196 204 L182 205 C177 192 173 174 171 156 C171 149 173 146 176 146 Z' },
      // Forearm flexors
      { muscle: 'forearms', hit: true, d: 'M181 211 C193 209 204 215 208 231 C211 248 210 264 208 278 L196 280 C190 262 184 244 180 228 C178 220 178 214 181 211 Z' },
      // Rectus abdominis
      { muscle: 'core', d: 'M122 162 L139 160 C141 188 141 214 139 238 C135 254 128 264 122 268 Z' },
      // External obliques
      { muscle: 'core', d: 'M143 160 C152 158 163 161 165 172 C163 190 159 206 157 220 C157 234 159 244 161 252 C155 256 149 258 144 258 C146 226 146 192 143 160 Z' },
      // Iliopsoas, in the hip crease
      { muscle: 'hip_flexors', hit: true, d: 'M136 266 C144 262 152 260 158 262 C154 272 147 282 139 290 C135 283 134 273 136 266 Z' },
      // Tensor fasciae latae on the outer hip
      { muscle: 'abductors', hit: true, d: 'M161 256 C167 262 171 272 171 286 C167 282 163 274 159 266 Z' },
      // Quadriceps
      { muscle: 'quads', d: 'M140 293 C150 283 164 273 172 281 C178 301 178 329 172 357 C168 373 162 383 152 385 C144 383 138 373 136 357 C134 335 136 311 140 293 Z' },
      // Adductors, inner thigh
      { muscle: 'adductors', d: 'M123 299 C128 293 134 293 137 297 C133 317 132 339 134 359 C128 345 124 323 123 307 Z' },
      // Gastrocnemius and soleus seen from the front, outer and inner
      { muscle: 'calves', d: 'M156 398 C166 404 170 424 168 442 C166 456 162 468 158 478 L152 476 C150 456 150 434 150 418 C150 406 152 400 156 398 Z' },
      { muscle: 'calves', d: 'M134 402 C140 398 145 402 146 412 C146 432 144 452 142 466 C136 452 132 430 132 414 Z' },
    ],
    lines: [
      'M138 86 C146 90 158 94 168 98',                   // collarbone
      'M139 186 L122 188', 'M140 210 L122 212', 'M140 232 L123 236', // abdominal bands
      'M166 388 C160 394 150 396 140 392',                // knee
      'M196 206 C192 208 186 208 182 206',                // elbow crease
      'M157 294 C153 322 152 350 154 382',                // rectus femoris
      'M139 352 C143 366 149 374 156 378',                // vastus medialis
      'M186 160 C188 174 189 188 188 200',                // biceps heads
    ],
    centreLines: ['M120 104 L120 150', 'M120 164 L120 266'],
    anchors: { neck: [130, 80], traps: [150, 92], shoulders: [184, 124], chest: [148, 126], biceps: [185, 178], forearms: [195, 244], core: [134, 208],
      hip_flexors: [146, 274], abductors: [166, 272], quads: [157, 330], adductors: [130, 322], calves: [158, 432] },
  },
  back: {
    silhouette: [TORSO, ARM, LEG],
    centre: [HEAD],
    regions: [
      // Back of the neck (splenius), above the trapezius
      { muscle: 'neck', hit: true, d: 'M121 60 C125 60 128 62 129 65 L129 74 L121 76 Z' },
      // Trapezius: upper, middle and lower fibres as one kite
      { muscle: 'traps', d: 'M121 78 L132 76 C136 84 150 92 172 98 C160 104 148 112 142 124 C136 142 128 164 121 182 Z' },
      // Posterior deltoid
      { muscle: 'shoulders', d: 'M171 100 C185 100 196 112 198 132 C199 144 198 152 196 158 C188 146 180 134 166 122 C165 112 166 104 171 100 Z' },
      // Rhomboids, infraspinatus and teres over the shoulder blade
      { muscle: 'middle_back', d: 'M144 128 C152 116 166 112 172 122 C174 136 168 150 158 160 C150 164 142 160 140 152 C139 144 141 135 144 128 Z' },
      // Latissimus dorsi
      { muscle: 'lats', d: 'M139 165 C150 165 164 157 172 151 C170 173 164 197 158 217 C152 229 142 237 128 241 C132 215 136 189 139 165 Z' },
      // Erector spinae
      { muscle: 'lower_back', d: 'M122 190 L131 186 C134 202 134 220 132 238 C130 244 126 248 122 250 Z' },
      // Triceps brachii
      { muscle: 'triceps', d: 'M176 146 C187 150 198 162 200 180 C201 192 199 200 196 206 L182 206 C176 192 172 172 170 154 C170 148 172 146 176 146 Z' },
      // Forearm extensors
      { muscle: 'forearms', hit: true, d: 'M181 211 C193 209 204 215 208 231 C211 248 210 264 208 278 L196 280 C190 262 184 244 180 228 C178 220 178 214 181 211 Z' },
      // Gluteus medius, above and outside the gluteus maximus
      { muscle: 'abductors', hit: true, d: 'M144 240 C156 240 166 246 170 258 C160 254 148 252 136 252 C138 246 140 242 144 240 Z' },
      // Gluteus maximus
      { muscle: 'glutes', d: 'M122 256 C138 252 158 254 170 264 C176 280 175 298 167 308 C153 314 136 313 122 307 Z' },
      // Hamstrings
      { muscle: 'hamstrings', d: 'M136 314 C150 310 166 310 174 318 C178 338 175 360 166 378 C160 386 152 386 146 382 C140 366 136 344 136 324 Z' },
      // Adductor magnus, seen between the hamstrings
      { muscle: 'adductors', d: 'M124 310 C128 308 132 310 134 316 C134 334 136 352 140 368 C132 356 126 334 124 318 Z' },
      // Gastrocnemius, both heads, and the soleus below
      { muscle: 'calves', d: 'M136 400 C144 390 162 390 168 404 C172 422 168 444 162 458 C156 466 148 466 143 458 C136 444 132 422 134 408 Z' },
    ],
    lines: [
      'M146 126 C140 140 138 152 140 158',               // shoulder blade edge
      'M153 400 C153 420 153 440 153 456',               // calf heads
      'M168 266 C160 270 146 272 132 270',               // glute fold, upper
      'M198 208 C194 212 188 212 184 210',               // elbow
    ],
    centreLines: ['M120 80 L120 252'],
    anchors: { neck: [126, 66], traps: [136, 110], shoulders: [185, 126], middle_back: [155, 136], lats: [152, 196], lower_back: [127, 220], triceps: [187, 178],
      forearms: [196, 244], abductors: [156, 251], glutes: [148, 284], hamstrings: [155, 344], adductors: [130, 334], calves: [153, 428] },
  },
}

export const MIRROR = 'matrix(-1 0 0 1 240 0)'
export const VIEWBOX = '0 0 240 520'
