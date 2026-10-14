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
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    SESSION_SECRET: z.string().min(32).optional(),
    PUBLIC_BASE_URL: z.url().optional(),
    CORS_ORIGIN: z.url().optional(),
    MAX_LISTS_PER_HOST: z.coerce.number().int().min(1).default(5),
    MAX_ITEMS_PER_LIST: z.coerce.number().int().min(1).default(100),
    DEV_LOGIN: flag.optional(),
  })
  .superRefine((env, ctx) => {
    // As credenciais do Supabase só são exigidas quando ele é o armazenamento escolhido
    if (env.STORE_DRIVER === 'supabase') {
      for (const key of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY'] as const) {
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'obrigatória quando STORE_DRIVER=supabase' });
      }
    }
    // Em produção não há padrões de desenvolvimento para login e sessão
    if (env.NODE_ENV === 'production') {
      for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SESSION_SECRET', 'PUBLIC_BASE_URL'] as const) {
        if (!env[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'obrigatória em produção' });
      }
    }
    // Login sem Google é só para desenvolvimento local: nunca sobe em produção
    if (env.NODE_ENV === 'production' && env.DEV_LOGIN) {
      ctx.addIssue({ code: 'custom', path: ['DEV_LOGIN'], message: 'proibida em produção' });
    }
    // As duas credenciais do Google andam juntas
    if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
      ctx.addIssue({ code: 'custom', path: ['GOOGLE_CLIENT_SECRET'], message: 'GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET vão juntas' });
    }
  });

// Padrões só para desenvolvimento local (em produção as variáveis são obrigatórias)
const DEV_PUBLIC_BASE_URL = 'http://localhost:4200';
const DEV_SESSION_SECRET = 'segredo-de-desenvolvimento-nao-use-em-producao';

export type StoreConfig =
  | { driver: 'memory' }
  | { driver: 'supabase'; url: string; secretKey: string };

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
}

export interface Config {
  port: number;
  // NODE_ENV=production
  production: boolean;
  enableApiDocs: boolean;
  store: StoreConfig;
  // Origem pública do app (Vercel): destino do callback do OAuth e única origem aceita em escritas
  publicBaseUrl: string;
  // Única origem liberada no CORS, e só nas rotas /sse/* (o SSE vai direto ao Cloud Run). Padrão: a do PUBLIC_BASE_URL
  corsOrigin: string;
  sessionSecret: string;
  // null quando o login com Google não está configurado (só em desenvolvimento)
  google: GoogleConfig | null;
  maxListsPerHost: number;
  maxItemsPerList: number;
  // Login de desenvolvimento (/auth/dev-login), sem passar pelo Google. Nunca em produção
  devLogin: boolean;
}

export class ConfigError extends Error {}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new ConfigError(`Configuração inválida:\n${lines.join('\n')}`);
  }
  const vars = parsed.data;
  const publicBaseUrl = new URL(vars.PUBLIC_BASE_URL ?? DEV_PUBLIC_BASE_URL).origin;
  return {
    port: vars.PORT,
    production: vars.NODE_ENV === 'production',
    // Swagger ligado em desenvolvimento e desligado em produção, salvo indicação explícita
    enableApiDocs: vars.ENABLE_API_DOCS ?? vars.NODE_ENV !== 'production',
    store:
      vars.STORE_DRIVER === 'supabase'
        ? { driver: 'supabase', url: vars.SUPABASE_URL!, secretKey: vars.SUPABASE_SECRET_KEY! }
        : { driver: 'memory' },
    publicBaseUrl,
    corsOrigin: vars.CORS_ORIGIN ? new URL(vars.CORS_ORIGIN).origin : publicBaseUrl,
    sessionSecret: vars.SESSION_SECRET ?? DEV_SESSION_SECRET,
    google:
      vars.GOOGLE_CLIENT_ID && vars.GOOGLE_CLIENT_SECRET
        ? { clientId: vars.GOOGLE_CLIENT_ID, clientSecret: vars.GOOGLE_CLIENT_SECRET }
        : null,
    maxListsPerHost: vars.MAX_LISTS_PER_HOST,
    maxItemsPerList: vars.MAX_ITEMS_PER_LIST,
    devLogin: vars.DEV_LOGIN ?? false,
  };
}
