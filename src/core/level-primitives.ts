import { z } from 'zod'

export const Vec3Schema = z.tuple([z.number(), z.number(), z.number()]).readonly()
export const CellSchema = z.tuple([z.number().int(), z.number().int()]).readonly()
export const RotationSchema = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
