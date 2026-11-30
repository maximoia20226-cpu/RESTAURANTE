# Seguridad — Restaurant Pro V2

## Resumen honesto
- **No es imposible garantizar “no jaquean”**; hardening no reemplaza auditoría profesional, pentest, monitoring ni actualizaciones.
- **Sin Node/npm.** No hay `package.json`/`package-lock`; no se ejecutó `npm audit`. CDNs externos deben pinnearse y auditarse. Aun no hay repo git en esta carpeta; no se pudo escanear `git log`. 
- **`supabaseAnonKey`** es `anon key` pública. **No es secreto.** `service_role` **nunca** en frontend. Si el usuario pide quitar todas las API keys del navegador, la arquitectura actual Supabase-js requiere `anon key`; para eliminarla se necesitaría backend proxy + sesión no-cookie, no implementado. **No** se pone `service_role` en `config.js`.
- **No hay cookies propias de sesión.** `supabase-js` usa `localStorage` + JWT `Authorization` + PKCE. Por eso **CSRF no aplica igual**; no hay `HttpOnly`/`SameSite` en sesión propia. La seguridad real es RLS/Auth. Si se requiere sesión `HttpOnly`, hay que implementar proxy con cookies `__Host-...`, `HttpOnly`, `Secure`, `SameSite=Lax/Strict` + CSRF token. **No** se puede reclamar `HttpOnly` hoy.
- **`applyOrderAdjustments`** no calcula propina/descuento a partir de `tip_rate`; `POS` envía montos. Pero **total/precio se recalcula en servidor** desde `order_items`, `restaurant.tax_rate`, `service_charge`; no se acepta `total` del cliente. Pagos `add_payment` re-verifican saldo; Stripe re-verifica `order_id`, `restaurant_id`, `public_token`, monto y signature.
- **`demo` deshabilitado por defecto** (`allowDemoMode=false`). Modo demo local no es producción y `localStorage` no es seguro contra XSS.

## Implementado
- **Auth:** Supabase Auth; `admin-create-user` `service_role`; PKCE; roles `owner/admin/waiter/cashier/kitchen`.
- **Passwords:** Supabase Auth hashing server-side. Contraseñas no se guardan en app. `admin-create-user` exige ≥12 chars. Recovery `resetPasswordForEmail`; expiración de enlaces en Supabase `email_otp_expiry`. No app `updateUser(password)` recovery page incluida.
- **RLS:** todas las tablas; no inserción pública; `create_order_internal` revocado; QR `security definer`; `place_qr_order` token; no `orders_insert_member`/`orders_update_member`/`payments_insert_cashier`/`order_items_*`; `service_role` solo Edge Functions.
- **Admin:** `canAccess`, `has_role`, no `window.RestaurantPro`, no autopromoción, solo `owner` crea `owner/admin`, no quitar último `owner`, `memberships` protegido, `qr_token` solo `regenerate_table_token`, `restaurant_id` inmutable.
- **Validación servidor:** `CHECK`, `UNIQUE`, `NOT NULL`, `length`, `numeric`, `rating`, `amount>0`, `price>=0`, `tax>=0`, RPC allowlist. `create_order_internal` usa precios DB. `apply_order_adjustments`, `add_payment`, `cancel_order`, `update_order_status`.
- **XSS:** `escapeHtml`, no `innerHTML` no escapado conocido, no `eval`, no `javascript:`, no inline `on*`, `<model-viewer>` solo, CSP `object-src 'none'`, `frame-ancestors 'none'`, `base-uri`, `form-action`. `charts.js` escapa labels/color.
- **CSRF:** no cookie auth; `form-action 'self'`, CSP; no `Access-Control-Allow-Credentials`. Edge Functions CORS `ALLOWED_ORIGINS`. **CSRF token no implementado** por no haber sesión cookie; si se añade cookie hay que añadir token.
- **HTTPS:** Vercel HTTPS + `Strict-Transport-Security`, `upgrade-insecure-requests`. No aplica a `python http.server`. `Cross-Origin-*`.
- **CORS:** `_shared/cors.ts` `ALLOWED_ORIGINS`, no `*`. `ALLOWED_ORIGINS` debe incluir dominio Vercel.
- **Rate limit:** `public.check_rate_limit` + `public.rate_limits`; QR, llamados, reseñas, pedidos staff, pagos, `admin-create-user`, `create-payment-intent`, `create_restaurant`. `stripe-webhook` no rate limit Stripe.
- **Auditoría:** `public.security_audit_log`, `log_security_event`, `security_audit_select_admin`. No log secrets. `security-event`. Supabase logs también.
- **Secrets:** no `service_role` frontend; no `STRIPE_SECRET_KEY`; no `STRIPE_WEBHOOK_SECRET`; `STRIPE_WEBHOOK_SECRET` obligatorio; `.gitignore`, `.env.example`, `.vercelignore`, `.vercelignore` excluye `supabase/`.
- **CORS/CSP:** headers `vercel.json`. CSP `script-src` sin `unsafe-inline`. `style-src 'unsafe-inline'`. CDN `esm.sh`, `unpkg`, `js.stripe`. `api.qrserver.com` no usado.
- **Uploads:** `product-media`, `file_size_limit=5242880`, `allowed_mime_types=PNG/JPEG/WebP`, no `upsert`, nombre aleatorio, cliente `accept`, `size`. `imageUrl` texto no ejecuta. `model_url`/`video_url` separados.
- **SQL injection:** PostgREST + funciones `p_*`; no SQL string de usuario; `format('%I')` solo identificadores fijos; `encodeURIComponent` en Edge Functions.
- **Pagos:** Stripe `create-payment-intent` `remaining` server; `STRIPE_SECRET_KEY` server; webhook HMAC SHA256 + `t=` 300s + `v1` + `safeEqual`; no procesar sin `STRIPE_WEBHOOK_SECRET`; `payment_intent.succeeded` `public_token`, `order_id`, `restaurant_id`, `provider_ref`, `amount_received`, no `paid`, no cancelled; `payment_intent.payment_failed`.
- **Debug production:** `allowDemoMode=false`; no `console` secretos; no `window.RestaurantPro`; `npm` no. `CONFIG` no secretos.
- **Stripe card:** no se guardan datos de tarjeta; Stripe Elements. 
- **QR token:** no se envía a `api.qrserver.com`; regenerate `regenerate_table_token`; `qr_token` protegido; `null` etc. (Self-host `window.QRCode` recomendado.)
- **Mixed content:** Vercel HTTPS; `img` no; `CSP upgrade-insecure-requests`. `http://localhost` solo dev.
- **`target=_blank`:** `rel="noopener"` en QR; no `noreferrer`. `printReceipt` `window.open` sin noopener para imprimir `about:blank`; no carga externo. `model-viewer` `ar`.
- **Service Worker:** `no-cache`, versión, no Supabase/Stripe/POST, no `unsafe-inline` extra.
- **`revoke`/`change` keys:** No se pueden revocar secretos desde este repo. Usuario debe rotar `supabase service_role`, `anon`, Stripe `sk`, `whsec`, `STRIPE_PUBLISHABLE_KEY`, `ALLOWED_ORIGINS`, admin passwords, QR tokens. **No hay acceso a dashboard ni producción; no se revocó nada.**
- **`git` history:** `RESTAURANTE-V2` no es repo git. No se pudo ejecutar `git log`/scan. Si hay repo externo, `git filter-repo`/BFG + rotar secretos. 

## No verificado / límites
- No hay Supabase real, no se ejecutó SQL ni Edge Functions ni `supabase test`. `schema.sql` sólo revisado estáticamente (`$$`/paréntesis balanceados; idempotencia no probada en Postgres real).
- No Stripe real. No pentest. No `npm audit` (sin `package-lock`, sin Node). No `git log`. No producción.
- `membership protect` trigger usa `auth.role()`. `service_role` bypass. Revisar `ADMIN` RLS real.
- `is_public_restaurant` + `get_public_menu` sin `cost`; `public_token`/`qr_token` no se exponen salvo `resolve_table` a quien tiene token. `order` `public_token` no se expone en `get_order_tracking`.
- `auth` no MFA/lockout app; Supabase `CAPTCHA`, `email_otp_expiry`, `minimum_password_length`, `JWT expiry`, `MFA` configure in dashboard.
- `inventory` `stock` no `check stock>=0`. No refund record `add_payment` cancelled. `cancel_order` no set `payment_status='refunded'`. No actual Stripe refund.
- `create_restaurant` no payment verification for SaaS plan (trialing). No Stripe Billing.
- `restaurants_update_admin` no `WITH CHECK` but RLS. `subscriptions` no payment proof.
- `waiter_calls` no RLS insert but `call_waiter` security definer. 
- `order_items` no delete member; no direct insert. 
- `products` `model_url`/`video_url` external URL not validated; `CSP media/img`. No SSRF server-side; `model-viewer` fetches. 
- `schema.sql` `storage.buckets.allowed_mime_types` requires Supabase Storage version. 
- `resetPasswordForEmail` no app update-password page. 
- `STRIPE` `api.stripe.com` `connect-src`. 
- `CORS` for `supabase-js` itself Supabase API cannot be restricted via app; rely on RLS. `ALLOWED_ORIGINS` only Edge Functions.
