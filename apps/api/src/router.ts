import { z } from "zod";
import {
  App,
  NotAMemberError,
  protectedProcedure,
  publicProcedure,
  router,
} from "@shared-apps/api-core";
import { dishesRouter } from "@shared-apps/dishes";
import type { Dishes } from "@shared-apps/dishes";
import type { Members } from "./members.ts";

// Health lives here, not in modules/: it has no business rules or tables.
const healthRouter = router({
  ping: publicProcedure.query(() => ({ ok: true as const })),
});

// Who is signed in, for the frontends' header and guard. Sign-in itself happens under
// /api/auth (Better Auth), not in tRPC.
const viewerRouter = router({
  me: protectedProcedure.query(({ ctx }) => ctx.viewer),
});

// An app's members, so a frontend can show names next to user ids (scores, fed up marks,
// who created a dish). Only that app's members may list them.
const membersRouter = (members: Members) =>
  router({
    list: protectedProcedure
      .input(z.object({ app: z.enum(Object.values(App)) }))
      .query(async ({ ctx, input }) => {
        if (!(await ctx.isMemberOf(input.app))) throw new NotAMemberError();
        return members.list(input.app);
      }),
  });

/** The module instances the procedures call, built once in main.ts. */
export type Modules = { dishes: Dishes; members: Members };

export const createAppRouter = ({ dishes, members }: Modules) =>
  router({
    health: healthRouter,
    viewer: viewerRouter,
    members: membersRouter(members),
    // What's for dinner. Every procedure is for its members only.
    dishes: dishesRouter(dishes),
  });

export type AppRouter = ReturnType<typeof createAppRouter>;
