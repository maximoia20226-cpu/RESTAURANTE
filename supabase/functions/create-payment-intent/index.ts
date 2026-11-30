import { handleOptions, json } from '../_shared/cors.ts';
import { restGet, restPost } from '../_shared/supabase.ts';

type OrderRow = {
  id: string;
  total: number;
  payment_status: string;
  status?: string;
  restaurant_id: string;
  restaurants: { currency: string } | null;
};

type PaymentRow = { amount: number };

async function checkRateLimit(key: string, max: number, windowSeconds: number): Promise<boolean> {
  const allowed = await restPost<boolean>('rpc/check_rate_limit', {
    p_key: key, p_max: max, p_window_seconds: windowSeconds,
  }, 'return=representation');
  return allowed === true;
}

async function logSecurityEvent(event: string, restaurantId: string | null, actor: string | null, detail: Record<string, unknown> = {}) {
  await restPost('rpc/log_security_event', {
    p_event: event,
    p_restaurant_id: restaurantId,
    p_actor: actor,
    p_detail: detail,
  }, 'return=minimal').catch(() => {});
}

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json(req, { error: 'Método no permitido' }, 405);

  try {
    const { orderId, publicToken } = await req.json();
    if (!orderId || !publicToken || typeof orderId !== 'string' || typeof publicToken !== 'string') {
      return json(req, { error: 'Faltan orderId o publicToken' }, 400);
    }

    // Rate limit por pedido+token. No revela si el pedido existe.
    if (!(await checkRateLimit(`payment-intent:${orderId}:${publicToken}`, 10, 300))) {
      await logSecurityEvent('rate_limit_exceeded', null, null, { function: 'create-payment-intent' });
      return json(req, { error: 'Demasiadas solicitudes. Intenta más tarde.' }, 429);
    }

    const orders = await restGet<OrderRow[]>(
      `orders?id=eq.${encodeURIComponent(orderId)}&public_token=eq.${encodeURIComponent(publicToken)}&select=id,total,payment_status,status,restaurant_id,restaurants(currency)`,
    );
    const order = orders[0];
    if (!order) return json(req, { error: 'Pedido no encontrado' }, 404);
    if (order.payment_status === 'paid' || order.payment_status === 'refunded') {
      return json(req, { error: 'El pedido ya está pagado' }, 409);
    }
    if (order.status === 'cancelled') {
      return json(req, { error: 'El pedido está cancelado' }, 409);
    }

    const payments = await restGet<PaymentRow[]>(
      `payments?order_id=eq.${encodeURIComponent(orderId)}&status=eq.completed&select=amount`,
    );
    const paid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    // Precio/pago verificado en servidor desde DB + Stripe; nunca confiar en total del cliente.
    const total = Number(order.total);
    const remaining = Math.round((total - paid) * 100) / 100;

    if (!Number.isFinite(total) || remaining <= 0) return json(req, { error: 'El pedido ya está pagado' }, 409);

    const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
    if (!stripeKey) {
      return json(req, {
        error: 'Pago en línea no configurado',
        code: 'STRIPE_NOT_CONFIGURED',
        remaining,
        message: 'Configura STRIPE_SECRET_KEY o solicita el pago al mesero.',
      }, 503);
    }

    const currency = (order.restaurants?.currency || 'USD').toLowerCase();
    const body = new URLSearchParams();
    body.set('amount', String(Math.round(remaining * 100)));
    body.set('currency', currency);
    body.set('automatic_payment_methods[enabled]', 'true');
    body.set('metadata[order_id]', order.id);
    body.set('metadata[restaurant_id]', order.restaurant_id);
    body.set('metadata[public_token]', publicToken);
    body.set('description', `Restaurant Pro - Pedido ${order.id.slice(0, 8)}`);

    const stripeRes = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });

    const stripe = await stripeRes.json();
    if (!stripeRes.ok) {
      return json(req, { error: stripe?.error?.message || 'Error de Stripe' }, 502);
    }

    return json(req, {
      clientSecret: stripe.client_secret,
      paymentIntentId: stripe.id,
      amount: remaining,
      currency,
    });
  } catch (error) {
    return json(req, { error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
