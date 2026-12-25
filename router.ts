import { authRouter } from "./auth-router";
import { fbmamRouter } from "./fbmam-router";
import { createRouter, publicQuery } from "./middleware";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  auth: authRouter,
  fbmam: fbmamRouter,
});

export type AppRouter = typeof appRouter;
