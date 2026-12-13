# Contributor guidance

Inspect the code, tests and docs before changes. Preserve authentication,
invitation admission, RLS, trip ownership and atomic capacity enforcement.
Never commit credentials, environments, browser sessions or database contents.
Do not run migrations, change environment files or enable features without approval.
Use the offline commands in README; database tests require a separate disposable
Supabase environment and explicit authorization. Keep synthetic previews outside
production routes. Read the installed Next.js documentation before framework changes.
Record verified results and remaining limitations in docs/DEVELOPMENT_STATUS.md.
