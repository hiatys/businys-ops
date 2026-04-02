import type { Middleware, MiddlewareContext, MiddlewareResult, NextFn } from "./types.js";

export type { Middleware, MiddlewareContext, MiddlewareResult, NextFn };

/**
 * Koa-style middleware pipeline runner.
 * Each middleware wraps the rest of the chain via `next()`.
 */
export function runMiddleware(
  middlewares: Middleware[],
  ctx: MiddlewareContext,
  handler: NextFn,
): Promise<MiddlewareResult> {
  let index = -1;

  function dispatch(i: number): Promise<MiddlewareResult> {
    if (i <= index) {
      return Promise.reject(new Error("next() called multiple times"));
    }
    index = i;

    if (i >= middlewares.length) {
      return handler();
    }

    const mw = middlewares[i]!;
    return mw.execute(ctx, () => dispatch(i + 1));
  }

  return dispatch(0);
}
