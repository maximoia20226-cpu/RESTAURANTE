# Restaurant Pro V2

Sistema completo de gestión para restaurantes: **carta QR**, pedidos desde el celular, cocina en vivo, mesas, llamados al mesero, pagos divididos, reseñas, inventario, compras, reportes y administración multi-local.

> **Sin Node.js, sin npm y sin build.** Todo el frontend es HTML, CSS y JavaScript estático (ES Modules). El backend es Supabase (Postgres, Auth, RLS, Realtime, Storage y Edge Functions en Deno) y el hosting recomendado es Vercel.

---

## 1. Funciones incluidas

### Carta pública del cliente (`cliente.html`)
- Acceso por QR con token no adivinable: `/menu/:slug/:token`.
- Categorías, búsqueda, platos destacados y recomendaciones.
- Ficha de producto con ingredientes, alérgenos, tiempo de preparación y **vista 3D/4D** (`model-viewer`) o video.
- Carrito persistente en el navegador, notas por plato y notas generales.
- Envío del pedido directo a cocina y a la mesa.
- Seguimiento en vivo: recibido → preparando → listo → servido → pagado.
- Llamar al mesero y pedir la cuenta.
- Pago en línea con Stripe (opcional) y calculadora para dividir la cuenta.
- Reseña con estrellas al finalizar.

### Panel administrativo (`index.html`)
- Login con Supabase Auth o modo demo local.
- Dashboard con ventas del día, pedidos activos, mesas, ticket promedio, gráficos y alertas.
- Punto de venta (POS): catálogo, carrito, propina, descuento, mesa o para llevar, crear y cobrar.
- Mesas: estado en vivo, comandas abiertas, QR por mesa, regenerar token.
- Cocina: tablero Kanban con columnas, tiempos y sonido de comanda nueva.
- Llamados: pendientes, en atención y resueltos.
- Avisos para Cocina y Mesero: audio personalizado y vibración en primer plano; notificaciones push en segundo plano, cuyo tono depende del sistema operativo.
- Carta: CRUD de platos y categorías, fotos, modelos 4D, disponibilidad y destacados.
- Reseñas: promedio, distribución por estrellas y moderación.
- Inventario: stock, mínimos, costos, ajustes y movimientos.
- Compras: órdenes a proveedores y recepción.
- Reportes: ventas por período, métodos de pago, productos top, margen estimado y exportación CSV.
- Usuarios y ajustes: equipo, roles, datos del local, moneda, impuestos, plan y multi-local.

### Roles
`owner`, `admin`, `waiter`, `cashier`, `kitchen`. Cada página valida el rol y Supabase aplica RLS a nivel de base de datos.

---

## 2. Estructura del proyecto

```
RESTAURANTE-V2/
├── index.html                  Panel administrativo
├── cliente.html                Carta pública / app del cliente
├── manifest.json               PWA
├── sw.js                       Service Worker (offline básico)
├── vercel.json                 Rewrites y cabeceras
├── .vercelignore               Excluye videos y backend del deploy
├── public/
│   ├── css/
│   │   ├── style.css           Base visual del panel
│   │   ├── app.css             Componentes del panel
│   │   ├── cliente.css         Base visual del cliente
│   │   └── cliente-v2.css      Componentes del cliente V2
│   ├── img/                    Logos e ilustraciones SVG
│   └── js/
│       ├── config.js           Credenciales públicas y modo demo
│       ├── supabase-client.js  Carga dinámica de supabase-js
│       ├── store.js            Capa de datos Supabase / demo
│       ├── ui.js               Utilidades de interfaz
│       ├── charts.js           Gráficos SVG sin dependencias
│       ├── app.js              Router y shell del panel
│       ├── checkout.js         Cobro y pagos divididos
│       ├── cliente.js          Lógica de la carta pública
│       └── pages/              Páginas del panel
└── supabase/
    ├── schema.sql              Tablas, triggers, RLS, RPC, Storage y Realtime
    ├── seed.sql                Datos demo idempotentes
    └── functions/
        ├── admin-create-user/  Crear usuarios con service_role
        ├── create-payment-intent/
        ├── stripe-webhook/
        └── _shared/
```

> Las políticas RLS están incluidas en `supabase/schema.sql`. No hace falta ejecutar un `policies.sql` aparte.

---

## 3. Probar sin backend (modo demo)

El modo demo se activa automáticamente cuando `public/js/config.js` no tiene credenciales reales de Supabase. Todos los datos se guardan en `localStorage`.

```powershell
cd C:\Users\PC\OneDrive\Escritorio\RESTAURANTE-V2
python -m http.server 8000
```

Abre:

- Panel: <http://localhost:8000/index.html>
- Carta de la mesa 1: <http://localhost:8000/cliente.html?slug=demo&mesa=demo-token-1>

### Usuarios demo

| Correo | Contraseña | Rol |
| --- | --- | --- |
| `admin@restaurantpro.app` | contraseña definida en el modo demo local (no producción) | Propietario |
| `mesero@restaurantpro.app` | `mesero123` | Mesero |
| `cajero@restaurantpro.app` | `cajero123` | Cajero |
| `cocina@restaurantpro.app` | `cocina123` | Cocina |

### Tokens QR demo

`demo-token-1` … `demo-token-10` (mesas 1 a 10; mesa 9 es Barra 1 y mesa 10 es Terraza 1).

### Flujo recomendado para probar todo

1. Entra al panel con el usuario admin y abre **Mesas**.
2. Pulsa **QR** en una mesa y abre la carta en otra pestaña (o copia el enlace).
3. Agrega platos, escribe tu nombre y envía el pedido.
4. En el panel entra a **Cocina**: verás la comanda. Pasa de *Pendiente* → *Preparando* → *Listo* → *Entregado*.
5. En la carta del cliente el seguimiento se actualiza solo. Paga en línea (modo demo), divide la cuenta y deja una reseña.
6. Revisa **Dashboard**, **Reseñas**, **Inventario** y **Reportes**.

Modo demo **solo si `allowDemoMode=true` en `public/js/config.js`**. En producción `allowDemoMode=false`: `?demo=1`/`rp_force_demo` no hacen nada. No usar modo demo con datos reales.

---

## 4. Conectar Supabase

1. Crea un proyecto en <https://supabase.com>.
2. En **SQL Editor**, ejecuta en orden:
   - `supabase/schema.sql`
   - `supabase/seed.sql`
3. En **Project Settings → API** copia:
   - `Project URL`
   - `anon public key`
4. Edita `public/js/config.js`:

```js
export const CONFIG = {
  supabaseUrl: 'https://TU-PROYECTO.supabase.co',
  supabaseAnonKey: 'TU_ANON_KEY',
  stripePublishableKey: '', // opcional
  defaultSlug: 'demo',
  // ...
};
```

5. Recarga el panel. El modo demo se desactiva automáticamente al detectar credenciales válidas.
6. Crea tu usuario propietario:
   - **Opción A (recomendada):** en **Authentication → Users → Add user**, crea el correo y contraseña. Luego en SQL Editor ejecuta:

```sql
-- Reemplaza los valores por los de tu usuario y local
insert into public.profiles (id, full_name, email)
select id, 'Mi nombre', email from auth.users where email = 'tu@correo.com'
on conflict (id) do update set full_name = excluded.full_name;

insert into public.memberships (restaurant_id, user_id, role, active)
select r.id, u.id, 'owner', true
from public.restaurants r, auth.users u
where r.slug = 'demo' and u.email = 'tu@correo.com'
on conflict (restaurant_id, user_id) do update set role = 'owner', active = true;
```

   - **Opción B:** despliega la Edge Function `admin-create-user` y crea usuarios desde el panel.

### Storage

`schema.sql` crea el bucket `product-media` y sus políticas. Si tu proyecto no lo crea automáticamente, créalo manualmente como **público** y ejecuta el bloque de Storage incluido al final de `schema.sql`.

### Realtime

`schema.sql` agrega las tablas `orders`, `order_items`, `payments`, `waiter_calls`, `reviews`, `restaurant_tables` e `inventory_items` a la publicación `supabase_realtime`. Si ya existían, revisa **Database → Replication** y actívalas.

---

## 5. Edge Functions (opcionales)

Las funciones están escritas en **Deno** y no requieren Node.js. Se pueden desplegar con la CLI de Supabase o crear desde el dashboard.

### Con Supabase CLI

```powershell
supabase login
supabase link --project-ref TU_PROJECT_REF
supabase functions deploy admin-create-user
supabase functions deploy create-payment-intent
supabase functions deploy stripe-webhook --no-verify-jwt
```

### Variables de entorno

```powershell
supabase secrets set STRIPE_SECRET_KEY=sk_live_xxx
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_xxx
```

`SUPABASE_URL`, `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY` las inyecta Supabase automáticamente.

### Crear usuarios

La función `admin-create-user` usa `service_role` y valida que quien llama sea `owner` o `admin` del local. El panel la invoca desde **Usuarios y ajustes → Invitar usuario**.

### Stripe

1. Crea una cuenta en <https://stripe.com>.
2. Copia la **publishable key** (`pk_...`) en `public/js/config.js`.
3. Guarda la **secret key** (`sk_...`) como `STRIPE_SECRET_KEY`.
4. Configura el webhook apuntando a:

```
https://TU-PROYECTO.supabase.co/functions/v1/stripe-webhook
```

5. Eventos mínimos: `payment_intent.succeeded`, `payment_intent.payment_failed`.
6. Copia el signing secret (`whsec_...`) a `STRIPE_WEBHOOK_SECRET`.

Si no configuras Stripe, la carta sigue funcionando. El administrador puede configurar Pago Móvil en **Usuarios y ajustes**; el cliente verá los datos, enviará una imagen del comprobante y el administrador la aprobará o rechazará en **Pagos por verificar**. El pedido no se marca pagado hasta la aprobación.

Para habilitar este flujo, ejecuta `supabase/mobile-payments.sql` en Supabase SQL Editor después de `supabase/schema.sql` (también es necesario en proyectos ya existentes). El comprobante se guarda en un bucket privado y solo owner/admin puede abrirlo. En **Usuarios y ajustes**, activa Pago Móvil e introduce banco, teléfono, cédula/RIF y titular. Se aceptan imágenes JPG, PNG y WEBP de hasta 5 MB.

### Avisos push en el teléfono

1. En un proyecto ya configurado, ejecuta `supabase/push-notifications.sql`; habilita `pg_net`, crea tablas protegidas y registra triggers para pedidos, llamados y solicitudes de cuenta. Para una instalación nueva, `supabase/schema.sql` ya incluye estos cambios.
2. Despliega `supabase/functions/push-notify` con `verify_jwt = false`. La función valida cada evento contra el registro privado creado por el trigger.
3. En **Supabase → Edge Functions → Secrets**, configura `PUSH_VAPID_PUBLIC_KEY` con la clave pública de `public/js/config.js` y `PUSH_VAPID_PRIVATE_KEY` con la clave privada VAPID. La privada nunca se guarda en Git.
4. En un teléfono, inicia sesión como Mesero o Cocina, abre **Cocina** o **Llamados** y pulsa **Activar avisos del teléfono**. El navegador solicitará permiso explícito.

La app debe instalarse en la pantalla de inicio en iPhone/iPad y tener permiso de notificaciones. El sistema operativo puede silenciar alertas según sus ajustes; la vibración push depende del soporte del dispositivo. No se puede pedir permiso desde el servidor ni activar avisos en un teléfono sin la acción del usuario.

### Avisos push en el teléfono

1. Ejecuta la versión actualizada de `supabase/schema.sql`; habilita `pg_net`, crea las tablas protegidas y registra triggers para pedidos, llamados y solicitudes de cuenta.
2. Despliega `supabase/functions/push-notify` con `verify_jwt = false`. La función valida el evento contra el registro privado del trigger antes de enviar.
3. En **Supabase → Edge Functions → Secrets**, configura `PUSH_VAPID_PUBLIC_KEY` con la clave pública de `public/js/config.js` y `PUSH_VAPID_PRIVATE_KEY` con la clave privada VAPID. La privada nunca se guarda en Git.
4. En un teléfono, inicia sesión como Mesero o Cocina, abre **Cocina** o **Llamados** y pulsa **Activar avisos del teléfono**. El navegador solicitará permiso explícito.

La app debe instalarse en la pantalla de inicio en iPhone/iPad y tener permiso de notificaciones. El sistema operativo puede silenciar alertas según sus ajustes; vibración push depende del soporte del dispositivo. No se puede pedir permiso desde el servidor ni activar avisos en un teléfono sin la acción del usuario.

---

## 6. Desplegar en Vercel

### Opción A: desde el dashboard

1. Sube la carpeta `RESTAURANTE-V2` a un repositorio de GitHub.
2. En Vercel: **Add New → Project → Import**.
3. Framework preset: **Other**. Build command: vacío. Output directory: `.` (raíz).
4. Deploy.

### Opción B: CLI

```powershell
vercel
vercel --prod
```

`vercel.json` ya incluye:

- Rewrites de `/menu/:slug/:token` y `/carta/:slug/:token` hacia `cliente.html`.
- Cabeceras de seguridad y caché para `/public`.

Los HTML usan rutas absolutas (`/public/css/...`, `/public/js/...`) para que la carta funcione igual en `/menu/demo/token` que en `/cliente.html?slug=demo`. El archivo `.vercelignore` excluye la carpeta `Nueva carpeta/` (videos de referencia) y `supabase/` del sitio publicado.

> En local no hay rewrites: usa `cliente.html?slug=demo&mesa=demo-token-1`. Las rutas bonitas `/menu/...` se prueban directamente en Vercel.

### URL final

- Panel: `https://tu-dominio.vercel.app/`
- Carta: `https://tu-dominio.vercel.app/menu/demo/aaaaaaaa-0000-0000-0000-000000000001`

Los tokens QR reales del `seed.sql` son UUID fijos:

```
aaaaaaaa-0000-0000-0000-000000000001  → Mesa 1
aaaaaaaa-0000-0000-0000-000000000002  → Mesa 2
...
aaaaaaaa-0000-0000-0000-000000000010  → Mesa 10
```

---

## 7. Multi-local y SaaS

- Un usuario puede tener membresías en varios restaurantes (`memberships`).
- El selector del topbar cambia de local sin cerrar sesión.
- `owner` puede crear locales desde **Usuarios y ajustes → Multi-local**.
- Cada local tiene su propio slug, mesas, productos, pedidos, reportes y plan.
- La carta pública se resuelve por `slug` + token de mesa.

### Planes

La tabla `plans` y `subscriptions` permite mostrar y cambiar planes. El cobro recurrente real se puede conectar después con Stripe Billing; el sistema ya guarda el plan activo y su estado.

---

## 8. Seguridad

- **Nunca** pongas la `service_role` key en `config.js` ni en el frontend.
- La `anon key` es pública; la seguridad real está en **RLS**.
- Los clientes anónimos solo pueden:
  - resolver una mesa por `slug` + token,
  - leer la carta pública (sin costos internos),
  - crear pedidos con `place_qr_order`,
  - consultar su pedido con `order_id` + `public_token`,
  - llamar al mesero, pedir la cuenta y dejar reseña.
- No se permite insertar pedidos anónimos directamente en `orders` ni crear locales por inserción directa; los locales se crean con la RPC `create_restaurant`, que asigna el rol `owner`.
- Los tokens QR se pueden regenerar; el anterior deja de funcionar.
- Los pagos manuales requieren usuario autenticado con rol adecuado.
- Los webhooks de Stripe se validan con firma.

---

## 9. PWA

- `manifest.json` permite instalar el panel o la carta en el celular.
- `sw.js` cachea el shell y los estáticos; el HTML usa network-first para recibir actualizaciones.
- No se cachean Supabase, Stripe ni peticiones `POST`.
- El service worker se registra solo fuera de `file://`.

---

## 10. Solución de problemas

| Problema | Causa probable | Solución |
| --- | --- | --- |
| “Restaurante no encontrado” | Slug incorrecto o sin seed | Ejecuta `seed.sql` o revisa `restaurants.slug` |
| “Código QR inválido” | Token regenerado o mesa inactiva | Abre el QR actual desde **Mesas** |
| No cargan datos en Supabase | RLS o membresía ausente | Verifica `memberships` y `profiles` |
| No aparecen pedidos en cocina | Realtime no activo | Activa la replicación de `orders` |
| El pago en línea no aparece | Stripe sin configurar o webhook mal apuntado | Revisa secrets y logs de Edge Functions |
| El modo demo no se desactiva | `rp_force_demo` en localStorage | Ejecuta `localStorage.removeItem('rp_force_demo')`; en producción `allowDemoMode=false` |
| Cambios no visibles en Vercel | Caché del service worker | Recarga forzada o sube la versión de `sw.js` |

---

## 11. Checklist de funciones

- [x] Carta QR con token seguro
- [x] Pedidos desde el celular
- [x] Cocina en vivo con tiempos
- [x] Mesas y estados
- [x] Llamados al mesero y cuenta
- [x] Pagos divididos y cobro parcial
- [x] Pago en línea con Stripe (opcional)
- [x] Reseñas y promedio
- [x] Reportes reales y CSV
- [x] Inventario y compras
- [x] Usuarios y roles
- [x] Multi-local
- [x] Carta 4D con `model-viewer`
- [x] PWA instalable
- [x] Modo demo sin backend

---

## 12. Créditos

Proyecto derivado de la idea y los flujos de **Menu4D**, reconstruido como una aplicación estática moderna sobre Supabase + Vercel.

El proyecto original `RESTAURANTE` se mantiene intacto; esta es la versión V2 independiente. Hardening de seguridad: ver `SECURITY.md`, `.env.example`, `.gitignore`, `vercel.json` y `supabase/schema.sql`.

