import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// Sobe o processo real do servidor, como o `npm run dev` / Cloud Run fariam.
function startServer(env: Record<string, string>) {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: new URL('..', import.meta.url),
    env: { PATH: process.env.PATH ?? '', ...env },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => (stdout += d));
  child.stderr.on('data', (d) => (stderr += d));
  const exited = new Promise<number | null>((resolve) => child.on('exit', resolve));
  return { child, exited, output: () => ({ stdout, stderr }) };
}

// Cada teste sobe um processo Node com tsx: com a suíte rodando em paralelo, 5 s não bastam
describe('subida do servidor', { timeout: 30_000 }, () => {
  it('recusa subir com config inválida e explica o que falta', async () => {
    const server = startServer({ STORE_DRIVER: 'supabase' });
    expect(await server.exited).not.toBe(0);
    const { stderr } = server.output();
    expect(stderr).toContain('Configuração inválida');
    expect(stderr).toContain('SUPABASE_URL');
    expect(stderr).toContain('SUPABASE_SECRET_KEY');
  });

  it('em produção exige as variáveis de login e sessão', async () => {
    const server = startServer({ NODE_ENV: 'production' });
    expect(await server.exited).not.toBe(0);
    const { stderr } = server.output();
    for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SESSION_SECRET', 'PUBLIC_BASE_URL']) {
      expect(stderr).toContain(key);
    }
  });

  it('sobe com a config padrão e responde', async () => {
    const server = startServer({ PORT: '0' });
    try {
      const port = await new Promise<string>((resolve, reject) => {
        server.child.stdout.on('data', () => {
          const match = /porta (\d+)/.exec(server.output().stdout);
          if (match) resolve(match[1]!);
        });
        server.exited.then(() => reject(new Error(server.output().stderr)));
      });
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(res.status).toBe(200);
    } finally {
      server.child.kill();
    }
  });
});
