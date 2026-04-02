import type { Middleware } from "../types.js";

export function createConfirmationMiddleware(): Middleware {
  return {
    name: "confirmation",
    async execute(ctx, next) {
      if (ctx.destructive && ctx.input["confirm"] !== true) {
        return {
          content: [{ type: "text", text: 'This is a destructive action. Add "confirm": true to proceed.' }],
          isError: true,
        };
      }
      return next();
    },
  };
}
