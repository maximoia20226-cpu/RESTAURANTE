import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const vapidPublicKey = Deno.env.get('PUSH_VAPID_PUBLIC_KEY');
  const vapidPrivateKey = Deno.env.get('PUSH_VAPID_PRIVATE_KEY');
  if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
    console.error('Falta configuración requerida para enviar push');
    return json({ error: 'Servicio de notificaciones no configurado' }, 500);
  }

  let payload: { event_key?: unknown; event_type?: unknown; record_id?: unknown };
  try {
    payload = await request.json();
  } catch {
    return json({ error: 'Solicitud inválida' }, 400);
  }

  const eventKey = typeof payload.event_key === 'string' ? payload.event_key : '';
  const eventType = typeof payload.event_type === 'string' ? payload.event_type : '';
  const recordId = typeof payload.record_id === 'string' ? payload.record_id : '';
  if (!['order', 'call', 'bill'].includes(eventType)
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(recordId)
    || eventKey !== `${eventType}:${recordId}`) {
    return json({ error: 'Evento inválido' }, 400);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: event, error: eventError } = await supabase
    .from('push_notification_events')
    .select('event_key, restaurant_id, event_type, record_id, created_at')
    .eq('event_key', eventKey)
    .maybeSingle();
  if (eventError) {
    console.error('No se pudo validar el evento push', eventError.message);
    return json({ error: 'No se pudo validar el evento' }, 500);
  }
  if (!event || event.event_type !== eventType || event.record_id !== recordId
    || Date.now() - new Date(event.created_at).getTime() > 24 * 60 * 60 * 1000) {
    return json({ error: 'Evento inexistente o vencido' }, 404);
  }

  let subscriptionQuery = supabase
    .from('push_subscriptions')
    .select('endpoint, subscription, role')
    .eq('restaurant_id', event.restaurant_id);
  subscriptionQuery = eventType === 'order'
    ? subscriptionQuery.in('role', ['waiter', 'kitchen'])
    : subscriptionQuery.eq('role', 'waiter');
  const { data: subscriptions, error: subscriptionError } = await subscriptionQuery;
  if (subscriptionError) {
    console.error('No se pudieron consultar las suscripciones push', subscriptionError.message);
    return json({ error: 'No se pudieron consultar los dispositivos' }, 500);
  }
  if (!subscriptions?.length) return json({ sent: 0 });
  const allowedHosts = [
    'fcm.googleapis.com',
    'updates.push.services.mozilla.com',
    'web.push.apple.com',
  ];
  const validSubscriptions = subscriptions.filter((item) => {
    try {
      const endpoint = new URL(item.endpoint);
      return endpoint.protocol === 'https:' && !endpoint.port
        && (allowedHosts.includes(endpoint.hostname) || endpoint.hostname.endsWith('.notify.windows.com'));
    } catch {
      return false;
    }
  });
  if (!validSubscriptions.length) return json({ sent: 0, failed: subscriptions.length });
  const uniqueSubscriptions = [...new Map(validSubscriptions.map((item) => [item.endpoint, item])).values()];

  const { error: deliveryError } = await supabase
    .from('push_notification_deliveries')
    .insert({ event_key: eventKey });
  if (deliveryError?.code === '23505') return json({ sent: 0, duplicate: true });
  if (deliveryError) {
    console.error('No se pudo registrar la entrega push', deliveryError.message);
    return json({ error: 'No se pudo registrar la entrega' }, 500);
  }

  webpush.setVapidDetails('https://restaurant2-eight.vercel.app', vapidPublicKey, vapidPrivateKey);
  const isOrder = eventType === 'order';
  const isBill = eventType === 'bill';
  const notification = {
    title: isOrder ? 'Nuevo pedido' : isBill ? 'Solicitaron la cuenta' : 'Llamado del salón',
    body: isOrder
      ? 'Hay una comanda nueva para preparar.'
      : isBill ? 'Una mesa está solicitando la cuenta.' : 'Un cliente necesita asistencia.',
    tag: eventKey,
  };

  const results = await Promise.allSettled(uniqueSubscriptions.map((item) => {
    const targetPage = isOrder && item.role === 'waiter' ? 'tables' : isOrder ? 'kitchen' : 'calls';
    const message = JSON.stringify({
      ...notification,
      url: `/index.html?push=${eventType}&record=${recordId}#${targetPage}`,
    });
    return webpush.sendNotification(item.subscription, message);
  }));
  const expiredEndpoints: string[] = [];
  let sent = 0;
  let failed = 0;
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      sent += 1;
    } else {
      failed += 1;
      const statusCode = result.reason?.statusCode;
      if (statusCode === 404 || statusCode === 410) expiredEndpoints.push(uniqueSubscriptions[index].endpoint);
      else console.error('No se pudo enviar push', statusCode || result.reason?.message || result.reason);
    }
  });

  if (expiredEndpoints.length) {
    const { error } = await supabase.from('push_subscriptions').delete().in('endpoint', expiredEndpoints);
    if (error) console.error('No se pudieron limpiar suscripciones vencidas', error.message);
  }
  return json({ sent, failed });
});
