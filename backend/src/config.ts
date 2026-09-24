import { z } from 'zod';

// Liga/desliga lido de variável de ambiente ("true"/"false").
const flag = z.enum(['true', 'false']).transform((v) => v === 'true');

const envSchema = z
  .object({
    NODE_ENV: z.string().optional(),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    ENABLE_API_DOCS: flag.optional(),
    STORE_DRIVER: z.enum(['memory', 'supabase']).default('memory'),
    SUPABASE_URL: z.url().optional(),
    SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    // As credenciais do Supabase só são exigidas quando ele é o armazenamento escolhido
    if (env.STORE_DRIVER === 'supabase') {
      for (const key of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY'] as const) {
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'obrigatória quando STORE_DRIVER=supabase' });
      }
    }
  });

export type StoreConfig =
  | { driver: 'memory' }
  | { driver: 'supabase'; url: string; secretKey: string };

export interface Config {
  port: number;
  enableApiDocs: boolean;
  store: StoreConfig;
}

export class ConfigError extends Error {}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Configuração inválida:\n${lines.join('\n')}`);
  }
  const vars = parsed.data;
  return {
    port: vars.PORT,
    // Swagger ligado em desenvolvimento e desligado em produção, salvo indicação explícita
    enableApiDocs: vars.ENABLE_API_DOCS ?? vars.NODE_ENV !== 'production',
    store:
      vars.STORE_DRIVER === 'supabase'
        ? { driver: 'supabase', url: vars.SUPABASE_URL!, secretKey: vars.SUPABASE_SECRET_KEY! }
        : { driver: 'memory' },
  };
}
