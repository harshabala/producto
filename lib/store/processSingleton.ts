/**
 * One value per Node process. `next dev` can load a module once per route bundle, so plain module-level
 * Maps would give /api/chat/plan and /api/chat/confirm (or OAuth start and callback) different copies.
 */
export function processSingleton<T>(key: string, create: () => T): T {
  const registry = globalThis as typeof globalThis & { __productoState?: Map<string, unknown> };
  registry.__productoState ??= new Map();
  if (!registry.__productoState.has(key)) registry.__productoState.set(key, create());
  return registry.__productoState.get(key) as T;
}
