import { z } from "zod";

export const registerSchema = z.object({
  // iOS añade espacios al autocompletar: se recorta y normaliza antes de validar
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(8).max(72),
  nombre: z.string().trim().min(1).max(80),
  invite: z
    .string()
    .trim()
    .min(6)
    .max(32)
    .regex(/^[A-Za-z0-9-]+$/)
    .transform((s) => s.toUpperCase()),
  idioma: z.enum(["es", "en"]).default("es"),
  consent: z.literal(true),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().pipe(z.email().max(254)),
  password: z.string().min(1).max(72),
});

export const uuidParam = z.uuid();
