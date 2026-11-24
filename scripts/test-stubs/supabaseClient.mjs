// Stands in for src/lib/supabaseClient.ts under `npm test`: that file builds a
// client from import.meta.env, which plain Node doesn't have. Pure rules never
// reach the network, so any use is a bug in the test.
export const supabase = new Proxy(
  {},
  {
    get() {
      throw new Error("supabase is not available in tests");
    },
  },
);
