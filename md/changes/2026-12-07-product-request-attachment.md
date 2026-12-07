# Product-request attachment filenames

## Report and cause

The customer reported that Send Request fails. Production Vercel logs on 7 December 2026 show three POST /api/product-request calls rejected by Brevo with HTTP 400, invalid_parameter, Unsupported file format. The logged attachment name was truncated before its extension. Live storefront www.proto.co.za was deployment dpl_34GAeMAoVmX3YdKh9geBoaMC4nqe at bd83442309cd8420b3fe9cc8c815bce1606674ca when inspected.

## Scoped change

api/product-request.js now reserves room for a canonical file extension, based on the already-validated image bytes. It strips directory components and sanitizes/truncates only the filename stem. This also supports extensionless image uploads. The image content, recipient selection, authentication, approval checks, rate limits and validation rules are unchanged. Header, Sidebar and MobileNav all use this endpoint.

## Verification

- Before the fix, executable handler tests reproduced HTTP 500 for a long PNG filename and an extensionless PNG.
- After the fix, all nine product-request tests pass. The actual handler uses mocked auth/profile/rate-limit transport and a mocked Brevo response that reproduces the extension rejection. No email is sent, and no live database is used.
- Covered verified extensions for JPG, PNG, WEBP and GIF, path/Unicode names, unapproved accounts and invalid bytes.
- Changed-file ESLint, git diff --check and production build pass.

## Release state

Local candidate only. No public repository push, production deployment, database changes, stock writes, basket writes or product-setting changes were made in this task. Release requires scoped owner approval. The inspected live deployment above is the rollback reference.
