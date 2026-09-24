import { describe, expect, it } from 'vitest';
import { openApiDocument } from '../src/openapi.js';
import { buildTestApp } from './helpers.js';

// Rotas da API: tudo sob /api, /auth e /sse. O /docs em si fica de fora.
const API_PREFIX = /^\/(api|auth|sse)(\/|$)/;

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  handle: { stack?: Layer[] };
  slash: boolean; // true quando montado em '/'
}

// Routers montados com prefixo esconderiam as rotas deste teste.
function prefixMountedRouters(stack: Layer[]): number {
  return stack.reduce(
    (n, layer) =>
      layer.handle.stack ? n + (layer.slash ? 0 : 1) + prefixMountedRouters(layer.handle.stack) : n,
    0,
  );
}

// Percorre a pilha do Express. Por convenção, routers são montados sem prefixo
// e declaram o caminho completo (o Express 5 não guarda o prefixo de montagem).
function registeredRoutes(stack: Layer[]): string[] {
  return stack.flatMap((layer) => {
    if (layer.route) {
      const path = layer.route.path.replace(/:(\w+)/g, '{$1}');
      return Object.keys(layer.route.methods).map((m) => `${m.toUpperCase()} ${path}`);
    }
    return layer.handle.stack ? registeredRoutes(layer.handle.stack) : [];
  });
}

function documentedRoutes(): string[] {
  return Object.entries(openApiDocument.paths).flatMap(([path, item]) =>
    Object.keys(item ?? {})
      .filter((k) => ['get', 'post', 'put', 'patch', 'delete'].includes(k))
      .map((m) => `${m.toUpperCase()} ${path}`),
  );
}

describe('documento OpenAPI', () => {
  const app = buildTestApp({ enableApiDocs: true }) as unknown as { router: { stack: Layer[] } };
  const registered = registeredRoutes(app.router.stack).filter((r) => API_PREFIX.test(r.split(' ')[1]!));

  it('não tem router montado com prefixo', () => {
    expect(prefixMountedRouters(app.router.stack)).toBe(0);
  });

  it('documenta toda rota registrada', () => {
    expect(registered.length).toBeGreaterThan(0);
    expect(registered.filter((r) => !documentedRoutes().includes(r))).toEqual([]);
  });

  it('não documenta rota que não existe', () => {
    expect(documentedRoutes().filter((r) => !registered.includes(r))).toEqual([]);
  });
});
