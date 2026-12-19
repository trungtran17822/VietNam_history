// Cloudflare Worker entry for the class session API.
// Bindings (wrangler.toml): DB (D1), ALLOWED_ORIGINS (comma-separated origins, or *), OPENAI_MODEL (optional).
// Secret (wrangler secret put OPENAI_API_KEY --env <staging|production>): switches the teacher assistant on.
import { handle, purgeExpired } from './handlers.js';
import { D1Store } from './store.js';

export default {
  fetch(request, env) {
    return handle(request, {
      store: new D1Store(env.DB),
      allowedOrigins: env.ALLOWED_ORIGINS,
      agent: { apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL }
    });
  },

  // Daily cron: delete sessions older than the 180-day retention window.
  async scheduled(_event, env) {
    await purgeExpired(new D1Store(env.DB));
  }
};
