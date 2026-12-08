import crypto from 'crypto';

export type PaymentProviderId =
  | 'MTN_MOMO'
  | 'ORANGE_MONEY'
  | 'FLUTTERWAVE'
  | 'PAYPAL'
  | 'STRIPE'
  | 'BANK_TRANSFER';

export interface PaymentProviderStatus {
  id: PaymentProviderId;
  label: string;
  shortLabel: string;
  type: 'mobile_money' | 'card_gateway' | 'wallet' | 'bank_transfer';
  mode: 'api_configured' | 'manual_proof_verification' | 'not_configured';
  availableAtCheckout: boolean;
  instantVerification: boolean;
  configured: boolean;
  currencies: string[];
  requiredEnvVars: string[];
  missingEnvVars: string[];
  instructions: string;
  supportsWebhooks: boolean;
}

function hasEnv(name: string): boolean {
  return Boolean((process.env[name] || '').trim());
}

/**
 * Returns truthful status for every supported payment adapter based strictly
 * on real server-side environment variables. NEVER claims a gateway is connected
 * when its credentials are missing!
 */
export function getPaymentProvidersStatus(): PaymentProviderStatus[] {
  const mtnApi = hasEnv('MTN_MOMO_API_KEY') && hasEnv('MTN_MOMO_SUBSCRIPTION_KEY');
  const orangeApi = hasEnv('ORANGE_MONEY_API_KEY') && hasEnv('ORANGE_MONEY_MERCHANT_KEY');
  const flutterwaveApi = hasEnv('FLUTTERWAVE_SECRET_KEY');
  const paypalApi = hasEnv('PAYPAL_CLIENT_ID') && hasEnv('PAYPAL_CLIENT_SECRET');
  const stripeApi = hasEnv('STRIPE_SECRET_KEY');

  return [
    {
      id: 'MTN_MOMO',
      label: 'MTN Mobile Money (Cameroon)',
      shortLabel: 'MTN MoMo',
      type: 'mobile_money',
      mode: mtnApi ? 'api_configured' : 'manual_proof_verification',
      availableAtCheckout: true,
      instantVerification: mtnApi,
      configured: true,
      currencies: ['XAF'],
      requiredEnvVars: ['MTN_MOMO_API_KEY', 'MTN_MOMO_SUBSCRIPTION_KEY'],
      missingEnvVars: mtnApi
        ? []
        : ['MTN_MOMO_API_KEY', 'MTN_MOMO_SUBSCRIPTION_KEY'].filter((k) => !hasEnv(k)),
      instructions: mtnApi
        ? 'Instant MTN MoMo API collection enabled.'
        : 'Transfer via MTN MoMo and submit your Transaction Reference ID. Order unlocks only after server-side verification by our finance desk.',
      supportsWebhooks: mtnApi,
    },
    {
      id: 'ORANGE_MONEY',
      label: 'Orange Money (Cameroon)',
      shortLabel: 'Orange Money',
      type: 'mobile_money',
      mode: orangeApi ? 'api_configured' : 'manual_proof_verification',
      availableAtCheckout: true,
      instantVerification: orangeApi,
      configured: true,
      currencies: ['XAF'],
      requiredEnvVars: ['ORANGE_MONEY_API_KEY', 'ORANGE_MONEY_MERCHANT_KEY'],
      missingEnvVars: orangeApi
        ? []
        : ['ORANGE_MONEY_API_KEY', 'ORANGE_MONEY_MERCHANT_KEY'].filter((k) => !hasEnv(k)),
      instructions: orangeApi
        ? 'Instant Orange Money API collection enabled.'
        : 'Transfer via Orange Money and submit your Transaction Reference ID. Order unlocks only after server-side verification by our finance desk.',
      supportsWebhooks: orangeApi,
    },
    {
      id: 'BANK_TRANSFER',
      label: 'Bank Transfer / Wire (CEMAC & International)',
      shortLabel: 'Bank Transfer',
      type: 'bank_transfer',
      mode: 'manual_proof_verification',
      availableAtCheckout: true,
      instantVerification: false,
      configured: true,
      currencies: ['XAF', 'EUR', 'USD'],
      requiredEnvVars: [],
      missingEnvVars: [],
      instructions:
        'Wire transfer to official MADECC GROUP account and submit bank receipt / reference. Unlocked after manual finance confirmation.',
      supportsWebhooks: false,
    },
    {
      id: 'FLUTTERWAVE',
      label: 'Flutterwave (Cards & Pan-African Mobile Money)',
      shortLabel: 'Flutterwave',
      type: 'card_gateway',
      mode: flutterwaveApi ? 'api_configured' : 'not_configured',
      availableAtCheckout: flutterwaveApi,
      instantVerification: flutterwaveApi,
      configured: flutterwaveApi,
      currencies: ['XAF', 'USD', 'EUR', 'NGN', 'GHS'],
      requiredEnvVars: ['FLUTTERWAVE_SECRET_KEY', 'FLUTTERWAVE_WEBHOOK_HASH'],
      missingEnvVars: ['FLUTTERWAVE_SECRET_KEY', 'FLUTTERWAVE_WEBHOOK_HASH'].filter((k) => !hasEnv(k)),
      instructions: flutterwaveApi
        ? 'Live Flutterwave checkout active with signed webhook verification.'
        : 'Awaiting server configuration (FLUTTERWAVE_SECRET_KEY & FLUTTERWAVE_WEBHOOK_HASH).',
      supportsWebhooks: true,
    },
    {
      id: 'STRIPE',
      label: 'Stripe (International Visa / Mastercard)',
      shortLabel: 'Stripe',
      type: 'card_gateway',
      mode: stripeApi ? 'api_configured' : 'not_configured',
      availableAtCheckout: stripeApi,
      instantVerification: stripeApi,
      configured: stripeApi,
      currencies: ['XAF', 'USD', 'EUR', 'GBP'],
      requiredEnvVars: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
      missingEnvVars: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'].filter((k) => !hasEnv(k)),
      instructions: stripeApi
        ? 'Live Stripe payments active with HMAC webhook verification.'
        : 'Awaiting server configuration (STRIPE_SECRET_KEY & STRIPE_WEBHOOK_SECRET).',
      supportsWebhooks: true,
    },
    {
      id: 'PAYPAL',
      label: 'PayPal (Global Digital Wallet)',
      shortLabel: 'PayPal',
      type: 'wallet',
      mode: paypalApi ? 'api_configured' : 'not_configured',
      availableAtCheckout: paypalApi,
      instantVerification: paypalApi,
      configured: paypalApi,
      currencies: ['USD', 'EUR', 'GBP'],
      requiredEnvVars: ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET'],
      missingEnvVars: ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET'].filter((k) => !hasEnv(k)),
      instructions: paypalApi
        ? 'Live PayPal checkout active.'
        : 'Awaiting server configuration (PAYPAL_CLIENT_ID & PAYPAL_CLIENT_SECRET).',
      supportsWebhooks: true,
    },
  ];
}

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies inbound payment webhook signatures cryptographically.
 * Always fails closed when the provider's webhook secret is not configured.
 */
export function verifyPaymentWebhookSignature(params: {
  provider: string;
  rawBody: string;
  headers: Record<string, string | string[] | undefined>;
}): { valid: boolean; reason: string } {
  const provider = params.provider.toUpperCase();
  const getHeader = (name: string): string => {
    const val = params.headers[name.toLowerCase()];
    return Array.isArray(val) ? String(val[0] || '') : String(val || '');
  };

  if (provider === 'FLUTTERWAVE') {
    const secret = (process.env.FLUTTERWAVE_WEBHOOK_HASH || '').trim();
    if (!secret) return { valid: false, reason: 'FLUTTERWAVE_WEBHOOK_HASH is not configured.' };
    const sig = getHeader('verif-hash').trim();
    if (!sig) return { valid: false, reason: 'Missing verif-hash header.' };
    return timingSafeCompare(sig, secret)
      ? { valid: true, reason: 'Verified Flutterwave verif-hash.' }
      : { valid: false, reason: 'Invalid Flutterwave webhook hash.' };
  }

  if (provider === 'STRIPE') {
    const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    if (!secret) return { valid: false, reason: 'STRIPE_WEBHOOK_SECRET is not configured.' };
    const sigHeader = getHeader('stripe-signature');
    if (!sigHeader) return { valid: false, reason: 'Missing stripe-signature header.' };
    const parts = Object.fromEntries(
      sigHeader.split(',').map((kv) => {
        const [k, v] = kv.split('=');
        return [k?.trim(), v?.trim()];
      })
    );
    const ts = parts.t;
    const v1 = parts.v1;
    if (!ts || !v1) return { valid: false, reason: 'Malformed stripe-signature header.' };
    const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
    if (!Number.isFinite(ageSec) || ageSec > 300) {
      return { valid: false, reason: 'Stripe webhook timestamp outside 5-minute replay window.' };
    }
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${ts}.${params.rawBody}`)
      .digest('hex');
    return timingSafeCompare(v1, expected)
      ? { valid: true, reason: 'Verified Stripe HMAC-SHA256 signature.' }
      : { valid: false, reason: 'Invalid Stripe webhook signature.' };
  }

  if (provider === 'MTN_MOMO' || provider === 'ORANGE_MONEY' || provider === 'PAYPAL') {
    const envName = `${provider}_WEBHOOK_SECRET`;
    const secret = (process.env[envName] || '').trim();
    if (!secret) return { valid: false, reason: `${envName} is not configured.` };
    const sig = getHeader('x-webhook-signature').trim() || getHeader('x-madecc-signature').trim();
    if (!sig) return { valid: false, reason: 'Missing x-webhook-signature header.' };
    const expected = crypto.createHmac('sha256', secret).update(params.rawBody).digest('hex');
    return timingSafeCompare(sig, expected)
      ? { valid: true, reason: `Verified ${provider} HMAC-SHA256 signature.` }
      : { valid: false, reason: `Invalid ${provider} webhook signature.` };
  }

  return { valid: false, reason: `Unsupported webhook provider "${provider}".` };
}

/**
 * Generates a cryptographically random MADECC digital product licence key.
 */
export function generateLicenseKey(prefix = 'MADECC-LIC'): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const block = (len: number) => {
    const bytes = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += alphabet[bytes[i] % alphabet.length];
    }
    return out;
  };
  return `${prefix}-${block(4)}-${block(4)}-${block(4)}`;
}
