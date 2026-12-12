// Supabase Edge Function: supabase/functions/whatsapp-send/index.ts
// Deploy with:
//   supabase secrets set WHATSAPP_PHONE_NUMBER_ID="..." WHATSAPP_ACCESS_TOKEN="..."
//   supabase functions deploy whatsapp-send
// Then set VITE_WHATSAPP_USE_EDGE_FUNCTION=true in your frontend `.env`.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface SendPayload {
  to?: string;
  message?: string;
  context?: 'souq_order' | 'sos_pin' | 'restaurant_booking';
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const phoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')?.trim();
  const accessToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN')?.trim();
  const apiVersion = Deno.env.get('WHATSAPP_API_VERSION')?.trim() || 'v21.0';

  if (!phoneNumberId || !accessToken) {
    return new Response(
      JSON.stringify({
        error: 'Server missing WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN secrets.',
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    const body = (await req.json()) as SendPayload;
    const digits = (body.to || '').replace(/[^0-9]/g, '');
    const text = (body.message || '').trim();

    if (!digits || digits.length < 8 || !text) {
      return new Response(
        JSON.stringify({ error: 'Valid recipient phone (`to`) and `message` are required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const metaRes = await fetch(
      `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: digits,
          type: 'text',
          text: {
            preview_url: body.context === 'sos_pin',
            body: text,
          },
        }),
      }
    );

    const metaJson = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok) {
      return new Response(
        JSON.stringify({
          error: metaJson?.error?.message || `Meta Graph API HTTP ${metaRes.status}`,
          details: metaJson,
        }),
        { status: metaRes.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        messageId: metaJson?.messages?.[0]?.id || null,
        raw: metaJson,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
