# Recipe box

A recipe book, menu planner and grocery list for phones, tablets and computers. Recipes are private until published.

- `index.html`: the app
- `backend.js`: talks to Supabase (sign-in, recipes, photos)
- `planner.js`: estimates step times and works out the cooking order
- `config.js`: the Supabase address and publishable key. Both are safe to be public.
- `supabase/schema.sql`: the database tables and privacy rules, for reference or to set up a copy

## Setup

1. **GitHub Pages:** Settings > Pages > Deploy from a branch > `main`, folder `/ (root)`.
2. **Google sign-in:** create a Web application OAuth client in Google Cloud. Use the site as the authorized JavaScript origin and `https://<project>.supabase.co/auth/v1/callback` as the authorized redirect URI. Enter the client ID and secret in Supabase under Authentication > Sign In / Providers > Google.
3. **Supabase URLs:** under Authentication > URL Configuration, set the Site URL to the page address and add it to the redirect URLs.
4. **Email sign-in:** turn it off in the same Sign In / Providers page. The app only uses Google.

## Who can use it

Only people in the `members` table. The owner adds them from the Books page. To open the app to everyone:

```sql
update private.settings set open_to_all = true;
```

## Reading recipes from photos and dictation

The `supabase/functions/read-recipe` function sends photos or dictated text to Claude. It needs an Anthropic API key, stored as the Edge Function secret `ANTHROPIC_API_KEY` in Supabase. Each person's monthly limit is `scan_limit` in `members`, and the limit for everyone together is:

```sql
update private.settings set scan_total = 100;
```

Never commit a secret key (`sb_secret_...` or `service_role`) to this repository.


## Releasing a change

Raise the number in both `version.json` and `VERSION` in `index.html`. Open copies of the app then offer an update.
