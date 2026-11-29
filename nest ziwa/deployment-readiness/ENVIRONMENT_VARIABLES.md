# Environment Variables

Use the supplied `.env.example` files as the authoritative variable inventory. This report intentionally does not reproduce environment values.

Never commit `.env`, `.env.local`, provider credentials, JWT secrets, database passwords, private keys, database dumps or production logs. Set values in the hosting provider's secret manager. Rotate any credential that may have been included in a shared archive or screenshot.

Before deployment, verify required variables and origins against the actual runtime code and hosting provider configuration. Do not activate payment providers until credentials, callback URLs and provider-side security configuration have been verified in sandbox.
