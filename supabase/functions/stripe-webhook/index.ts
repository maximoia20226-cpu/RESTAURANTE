import { env, restGet, restPost } from '../_shared/supabase.ts';

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifyStripeSignature(payload: string, header: string, secret: string): Promise<boolean> {
  const parts = header.split(',').reduce<Record<string, string>>((acc, part) => {
    const eq = part.indexOf('=');
    if (eq !== -1) {
      const key = part.slice(0, eq);
      const value = part.slice(eq + 1);
      if (key && value) acc[key] = value;
    }
    return acc;
  }, {});

  const timestamp = parts['t'];
  const signature = parts['v1'];
  if (!timestamp || !signature) return false;

  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > 300) return false;

  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${payload}`));
  return safeEqual(toHex(digest), signature);
}

type OrderRow = { id: string; restaurant_id: string; total: number; payment_status: string; status: string };
type PaymentRow = { amount: number };

async function logSecurityEvent(event: string, restaurantId: string | null, actor: string | null, detail: Record<string, unknown> = {}) {
  await restPost('rpc/log_security_event', {
    p_event: event,
    p_restaurant_id: restaurantId,
    p_actor: actor,
    p_detail: detail,
  }, 'return=minimal').catch(() => {});
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Método no permitido', { status: 405 });

  const payload = await req.text();
  const signature = req.headers.get('stripe-signature') || '';
  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');

  // En producción la firma Stripe es OBLIGATORIA. No procesar webhooks sin verificar.
  if (!webhookSecret) return new Response('STRIPE_WEBHOOK_SECRET no configurado', { status: 500 });
  const valid = await verifyStripeSignature(payload, signature, webhookSecret);
  if (!valid) {
    await logSecurityEvent('stripe_webhook_invalid_signature', null, null, {});
    return new Response('Firma inválida', { status: 400 });
  }

  let event: { type?: string; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(payload);
  } catch {
    return new Response('JSON inválido', { status: 400 });
  }

  if (event.type === 'payment_intent.payment_failed') {
    const intent = (event.data?.object || {}) as Record<string, unknown>;
    const metadata = (intent.metadata || {}) as Record<string, unknown>;
    const orderId = metadata.order_id ? String(metadata.order_id) : null;
    const restaurantId = metadata.restaurant_id ? String(metadata.restaurant_id) : null;
    await logSecurityEvent('stripe_payment_failed', restaurantId, null, { order_id: orderId, intent_id: intent.id ?? null });
    return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  if (event.type === 'payment_intent.succeeded') {
    const intent = (event.data?.object || {}) as Record<string, unknown>;
    const metadata = (intent.metadata || {}) as Record<string, unknown>;
    const orderId = metadata.order_id ? String(metadata.order_id) : null;
    const restaurantId = metadata.restaurant_id ? String(metadata.restaurant_id) : null;
    const amountReceived = Number(intent.amount_received ?? intent.amount ?? 0);
    const amount = Math.round(amountReceived) / 100;
    const intentId = intent.id ? String(intent.id) : null;

    if (orderId && restaurantId && amount > 0 && intentId) {
      // Verificar pedido real y que restaurante/order/public_token coincidan.
      const orders = await restGet<OrderRow[]>(
        `orders?id=eq.${encodeURIComponent(orderId)}&restaurant_id=eq.${encodeURIComponent(restaurantId)}&select=id,restaurant_id,total,payment_status,status`,
      );
      const order = orders[0];
      if (!order) {
        await logSecurityEvent('stripe_webhook_unknown_order', restaurantId, null, { order_id: orderId, intent_id: intentId });
        return new Response('Pedido desconocido', { status: 200 });
      }
      if (order.payment_status === 'paid' || order.payment_status === 'refunded') {
        return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (order.status === 'cancelled') {
        return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      const payments = await restGet<PaymentRow[]>(
        `payments?order_id=eq.${encodeURIComponent(orderId)}&status=eq.completed&select=amount`,
      );
      const paid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const total = Number(order.total);
      const remaining = Math.round((total - paid) * 100) / 100;

      // No registrar más de lo que queda. Stripe ya cobró `remaining` por create-payment-intent, pero re-verificamos.
      if (amount <= remaining + 0.01) {
        try {
          await restPost('payments?on_conflict=provider_ref', {
            restaurant_id: restaurantId,
            order_id: orderId,
            amount,
            method: 'online',
            status: 'completed',
            provider: 'stripe',
            provider_ref: intentId,
            split_label: 'Pago en línea',
          }, 'resolution=ignore-duplicates,return=representation');
        } catch (error) {
          await logSecurityEvent('stripe_payment_record_failed', restaurantId, null, { order_id: orderId, intent_id: intentId });
          return new Response('Error registrando pago', { status: 200 });
        }
      } else {
        await logSecurityEvent('stripe_webhook_amount_mismatch', restaurantId, null, { order_id: orderId, intent_id: intentId, amount, remaining });
      }
    }
  }

  return new Response(JSON.stringify({ received: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
});
